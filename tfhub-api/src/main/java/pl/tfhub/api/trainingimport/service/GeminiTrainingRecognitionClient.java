package pl.tfhub.api.trainingimport.service;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Component;
import org.springframework.beans.factory.annotation.Qualifier;
import pl.tfhub.api.trainingimport.config.TrainingImportProperties;
import pl.tfhub.api.training.enums.TrainingType;

@Component
public class GeminiTrainingRecognitionClient {

	private static final Logger LOGGER = LoggerFactory.getLogger(GeminiTrainingRecognitionClient.class);
	private static final String API_ENDPOINT =
			"https://generativelanguage.googleapis.com/v1beta/models/";
	private static final Pattern MODEL_ID = Pattern.compile("[A-Za-z0-9._-]{1,100}");
	private static final String TEMPO_PROMPT_RESOURCE = "prompts/training-import-recognition.txt";
	private static final String FREE_TEXT_PROMPT_RESOURCE = "prompts/free-text-training-import-recognition.txt";

	private final HttpClient httpClient;
	private final ObjectMapper objectMapper;
	private final TrainingImportProperties properties;
	private final String tempoPrompt;
	private final String freeTextPrompt;

	public GeminiTrainingRecognitionClient(
			ObjectMapper objectMapper,
			@Qualifier("geminiHttpClient") HttpClient httpClient,
			TrainingImportProperties properties) {
		this.objectMapper = objectMapper;
		this.properties = properties;
		this.httpClient = httpClient;
		this.tempoPrompt = loadPrompt(TEMPO_PROMPT_RESOURCE);
		this.freeTextPrompt = loadPrompt(FREE_TEXT_PROMPT_RESOURCE);
	}

	public GeminiRecognitionResponse recognize(byte[] optimizedJpeg) {
		return recognize(optimizedJpeg, TrainingType.TEMPO);
	}

	public GeminiRecognitionResponse recognize(byte[] optimizedJpeg, TrainingType trainingType) {
		String model = properties.getGeminiModel() == null ? "" : properties.getGeminiModel().strip();
		String apiKey = properties.getGeminiApiKey() == null ? "" : properties.getGeminiApiKey().strip();
		if (!MODEL_ID.matcher(model).matches() || apiKey.isEmpty()) {
			throw new TrainingImportProcessingException(
					"GEMINI_CONFIGURATION_MISSING",
					"Rozpoznawanie zdjęć nie jest skonfigurowane.");
		}

		try {
			String prompt = switch (trainingType) {
				case TEMPO -> tempoPrompt;
				case FREE_TEXT -> freeTextPrompt;
			};
			String requestBody = objectMapper.writeValueAsString(createRequest(optimizedJpeg, prompt));
			String diagnosticId = properties.isGeminiDiagnosticLoggingEnabled()
					? UUID.randomUUID().toString() : null;
			HttpRequest request = HttpRequest.newBuilder()
					.uri(URI.create(API_ENDPOINT + model + ":generateContent"))
					.timeout(Duration.ofMillis(properties.getProcessingRequestTimeoutMs()))
					.header("Content-Type", "application/json")
					.header("x-goog-api-key", apiKey)
					.POST(HttpRequest.BodyPublishers.ofString(requestBody, StandardCharsets.UTF_8))
					.build();
			if (diagnosticId != null) {
				LOGGER.info("Gemini diagnostic id={} request method=POST url={} content-type=application/json body={}",
						diagnosticId, request.uri(), redactApiKey(requestBody, apiKey));
			}
			HttpResponse<String> response = httpClient.send(
					request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
			if (diagnosticId != null) {
				LOGGER.info("Gemini diagnostic id={} response status={} body={}",
						diagnosticId, response.statusCode(), redactApiKey(response.body(), apiKey));
			}
			if (response.statusCode() < 200 || response.statusCode() >= 300) {
				throw providerFailure(response.statusCode());
			}
			return new GeminiRecognitionResponse(
					response.body(), extractCandidateText(response.body()), isTruncated(response.body()));
		} catch (TrainingImportProcessingException exception) {
			throw exception;
		} catch (java.net.http.HttpTimeoutException exception) {
			throw new TrainingImportProcessingException(
					"GEMINI_TIMEOUT", "Rozpoznawanie zdjęcia trwało zbyt długo.", true);
		} catch (InterruptedException exception) {
			Thread.currentThread().interrupt();
			throw new TrainingImportProcessingException(
					"GEMINI_INTERRUPTED", "Rozpoznawanie zdjęcia zostało przerwane.", true);
		} catch (IOException exception) {
			throw new TrainingImportProcessingException(
					"GEMINI_REQUEST_FAILED", "Nie udało się rozpoznać zdjęcia.", true);
		} catch (JacksonException | IllegalArgumentException exception) {
			throw new TrainingImportProcessingException(
					"GEMINI_REQUEST_FAILED", "Nie udało się rozpoznać zdjęcia.");
		}
	}

	private String redactApiKey(String body, String apiKey) {
		String escapedKey = objectMapper.writeValueAsString(apiKey);
		escapedKey = escapedKey.substring(1, escapedKey.length() - 1);
		return body.replace(apiKey, "[REDACTED]").replace(escapedKey, "[REDACTED]");
	}

	private ObjectNode createRequest(byte[] image, String prompt) {
		ObjectNode request = objectMapper.createObjectNode();
		ArrayNode contents = request.putArray("contents");
		ArrayNode parts = contents.addObject().putArray("parts");
		parts.addObject().put("text", prompt);
		parts.addObject().putObject("inline_data")
				.put("mime_type", "image/jpeg")
				.put("data", Base64.getEncoder().encodeToString(image));
		ObjectNode generationConfig = request.putObject("generationConfig");
		generationConfig.put("responseMimeType", "application/json");
		generationConfig.put("maxOutputTokens", properties.getGeminiMaxOutputTokens());
		generationConfig.put("temperature", 0);
		return request;
	}

	private String loadPrompt(String resource) {
		try (InputStream input = getClass().getClassLoader().getResourceAsStream(resource)) {
			if (input == null) {
				throw new IllegalStateException("Gemini recognition prompt is missing: " + resource);
			}
			return new String(input.readAllBytes(), StandardCharsets.UTF_8);
		} catch (IOException exception) {
			throw new IllegalStateException("Gemini recognition prompt could not be read: " + resource, exception);
		}
	}

	private boolean isTruncated(String rawResponse) {
		try {
			return "MAX_TOKENS".equals(objectMapper.readTree(rawResponse)
					.path("candidates").path(0).path("finishReason").asString(""));
		} catch (JacksonException exception) {
			return false;
		}
	}

	private String extractCandidateText(String rawResponse) {
		try {
			JsonNode root = objectMapper.readTree(rawResponse);
			JsonNode parts = root.path("candidates").path(0).path("content").path("parts");
			if (!parts.isArray()) {
				return null;
			}
			StringBuilder text = new StringBuilder();
			for (JsonNode part : parts) {
				JsonNode textPart = part.get("text");
				if (textPart != null && textPart.isTextual()) {
					text.append(textPart.textValue());
				}
			}
			if (text.isEmpty()) {
				return null;
			}
			return text.toString();
		} catch (JacksonException exception) {
			return null;
		}
	}

	private TrainingImportProcessingException providerFailure(int statusCode) {
		if (statusCode == 408) {
			return new TrainingImportProcessingException(
					"GEMINI_TIMEOUT", "Rozpoznawanie zdjęcia trwało zbyt długo.", true);
		}
		if (statusCode == 429) {
			return new TrainingImportProcessingException(
					"GEMINI_RATE_LIMITED", "Usługa rozpoznawania jest chwilowo przeciążona.", true);
		}
		if (statusCode >= 500) {
			return new TrainingImportProcessingException(
					"GEMINI_UNAVAILABLE", "Usługa rozpoznawania jest chwilowo niedostępna.", true);
		}
		return new TrainingImportProcessingException(
				"GEMINI_REQUEST_REJECTED", "Usługa rozpoznawania odrzuciła zdjęcie.");
	}

	public record GeminiRecognitionResponse(String rawResponse, String candidateText, boolean truncated) {

		public GeminiRecognitionResponse(String rawResponse, String candidateText) {
			this(rawResponse, candidateText, false);
		}
	}
}
