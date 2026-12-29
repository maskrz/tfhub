package pl.tfhub.api.testingsession.service;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import org.springframework.stereotype.Service;
import pl.tfhub.api.testingsession.enums.TestingProtocol;
import tools.jackson.core.JacksonException;
import tools.jackson.core.JsonParser;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.core.json.JsonFactory;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

@Service
public class ContactMatMeasurementParser {

	private static final int MAX_BYTES = 16 * 1024;
	private static final Set<String> STATUSES = Set.of("VALID", "INVALID", "CANCELLED");
	private static final JsonFactory JSON_FACTORY = JsonFactory.builder()
			.enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
			.build();
	private static final ObjectMapper MAPPER = JsonMapper.builder()
			.enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
			.build();

	public ContactMatMeasurement parse(String raw, TestingProtocol expectedProtocol) {
		if (raw == null || raw.isEmpty() || raw.getBytes(StandardCharsets.UTF_8).length > MAX_BYTES
				|| expectedProtocol == null) {
			throw new IllegalArgumentException("Invalid contact mat measurement");
		}
		try (JsonParser parser = JSON_FACTORY.createParser(raw)) {
			JsonNode root = MAPPER.readTree(parser);
			if (root == null || !root.isObject() || parser.nextToken() != null
					|| !root.path("v").isIntegralNumber() || !root.path("v").canConvertToInt()
					|| root.path("v").intValue() != 1
					|| !"result".equals(text(root, "type"))) {
				throw new IllegalArgumentException("Invalid contact mat result envelope");
			}
			String id = text(root, "id");
			String protocol = text(root, "test");
			String status = text(root, "status");
			JsonNode simulated = root.path("simulated");
			if (id == null || !id.matches("[0-9a-f]{16}") || "0000000000000000".equals(id)
					|| !expectedProtocol.name().equals(protocol)
					|| status == null || !STATUSES.contains(status) || !simulated.isBoolean()) {
				throw new IllegalArgumentException("Invalid contact mat result identity or status");
			}
			Integer completed = optionalInteger(root, "completed_jumps");
			String metricName = switch (expectedProtocol) {
				case CMJ -> "jump_height_m";
				case DJ -> "rsi";
				case POGO -> "average_contact_time_ms";
			};
			BigDecimal metric = optionalDecimal(root, metricName);
			JsonNode jumps = root.path("jumps");
			boolean completePogoSeries = jumps.isArray() && jumps.size() == 10;
			return new ContactMatMeasurement(raw, id, expectedProtocol, status,
					simulated.booleanValue(), completed, completePogoSeries, metric);
		} catch (JacksonException exception) {
			throw new IllegalArgumentException("Malformed contact mat result", exception);
		}
	}

	private String text(JsonNode root, String field) {
		JsonNode node = root.path(field);
		return node.isString() ? node.stringValue() : null;
	}

	private Integer optionalInteger(JsonNode root, String field) {
		JsonNode node = root.path(field);
		if (node.isMissingNode() || node.isNull()) {
			return null;
		}
		if (!node.isIntegralNumber() || !node.canConvertToInt()) {
			throw new IllegalArgumentException("Invalid " + field);
		}
		return node.intValue();
	}

	private BigDecimal optionalDecimal(JsonNode root, String field) {
		JsonNode node = root.path(field);
		if (node.isMissingNode() || node.isNull()) {
			return null;
		}
		if (!node.isNumber()) {
			throw new IllegalArgumentException("Invalid " + field);
		}
		return node.decimalValue();
	}
}
