package pl.tfhub.api.athlete.controller;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.Year;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import pl.tfhub.api.athlete.dto.request.ChangeAthleteStatusRequest;
import pl.tfhub.api.athlete.dto.request.CreateAthleteRequest;
import pl.tfhub.api.athlete.dto.request.SearchAthletesRequest;
import pl.tfhub.api.athlete.dto.request.UpdateAthleteRequest;
import pl.tfhub.api.athlete.dto.response.AthleteResponse;
import pl.tfhub.api.athlete.entity.Athlete;
import pl.tfhub.api.athlete.enums.Gender;
import pl.tfhub.api.athlete.exception.AthleteAlreadyExistsException;
import pl.tfhub.api.athlete.exception.AthleteAliasConflictException;
import pl.tfhub.api.athlete.exception.AthleteNotFoundException;
import pl.tfhub.api.athlete.service.AthleteService;
import pl.tfhub.api.result.dto.response.AthleteResultHistoryResponse;
import pl.tfhub.api.result.enums.ResultType;
import pl.tfhub.api.result.exception.InvalidResultSearchException;
import pl.tfhub.api.result.service.ResultService;
import pl.tfhub.api.test.dto.response.TestResponse;
import pl.tfhub.api.test.enums.TestCategory;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(AthleteController.class)
class AthleteControllerTests {

	@Autowired
	private MockMvc mockMvc;

	@MockitoBean
	private AthleteService athleteService;

	@MockitoBean
	private ResultService resultService;

	@Test
	void retrievesTestsWithResultsAsResponseDtos() throws Exception {
		when(resultService.getTestsWithResultsForAthlete(42L)).thenReturn(List.of(
				new TestResponse(10L, "40 m sprint", "s", TestCategory.TIME, false, true),
				new TestResponse(11L, "Long jump", "m", TestCategory.DISTANCE, true, false)));

		mockMvc.perform(get("/api/athletes/42/tests"))
				.andExpect(status().isOk())
				.andExpect(content().json("""
						[
						  {"id":10,"name":"40 m sprint","unit":"s","category":"TIME",
						   "higherIsBetter":false,"active":true,"contactMatCode":null},
						  {"id":11,"name":"Long jump","unit":"m","category":"DISTANCE",
						   "higherIsBetter":true,"active":false,"contactMatCode":null}
						]
						""", true))
				.andExpect(jsonPath("$[0].class").doesNotExist());

		verify(resultService).getTestsWithResultsForAthlete(42L);
	}

	@Test
	void retrievesFilteredAthleteResultsAsResponseDtos() throws Exception {
		LocalDate date = LocalDate.parse("2025-03-01");
		List<Long> testIds = List.of(10L, 11L);
		when(resultService.getAthleteResultHistory(42L, testIds, date, date)).thenReturn(List.of(
				new AthleteResultHistoryResponse(
						101L, 10L, "40 m sprint", "s", date, new BigDecimal("5.420"), ResultType.TRAINING),
				new AthleteResultHistoryResponse(
						102L, 10L, "40 m sprint", "s", date, new BigDecimal("5.300"), ResultType.COMPETITION)));

		mockMvc.perform(get("/api/athletes/42/results")
						.queryParam("testIds", "10", "11")
						.queryParam("fromDate", "2025-03-01")
						.queryParam("toDate", "2025-03-01"))
				.andExpect(status().isOk())
				.andExpect(content().json("""
						[
						  {"id":101,"testId":10,"testName":"40 m sprint","testUnit":"s",
						   "resultDate":"2025-03-01","value":5.420,"type":"TRAINING"},
						  {"id":102,"testId":10,"testName":"40 m sprint","testUnit":"s",
						   "resultDate":"2025-03-01","value":5.300,"type":"COMPETITION"}
						]
						""", true))
				.andExpect(jsonPath("$[0].athlete").doesNotExist())
				.andExpect(jsonPath("$[0].class").doesNotExist());

		verify(resultService).getAthleteResultHistory(42L, testIds, date, date);
	}

	@Test
	void rejectsInvalidAthleteProfileSearchParameters() throws Exception {
		mockMvc.perform(get("/api/athletes/42/results").queryParam("testIds", "0"))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.title").value("Invalid result search"));
		mockMvc.perform(get("/api/athletes/42/results").queryParam("testIds", "not-a-number"))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.title").value("Invalid result search"));
		mockMvc.perform(get("/api/athletes/42/results").queryParam("fromDate", "not-a-date"))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.title").value("Invalid result search"));
	}

	@Test
	void mapsMissingAthleteAndRejectsInvalidAthleteIdForProfileOperations() throws Exception {
		when(resultService.getTestsWithResultsForAthlete(404L))
				.thenThrow(new AthleteNotFoundException(404L));
		mockMvc.perform(get("/api/athletes/404/tests"))
				.andExpect(status().isNotFound())
				.andExpect(jsonPath("$.title").value("Athlete not found"));
		mockMvc.perform(get("/api/athletes/0/results"))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.title").value("Invalid athlete ID"));
		mockMvc.perform(get("/api/athletes/not-a-number/tests"))
				.andExpect(status().isBadRequest());
	}

	@Test
	void updatesAthleteAndReturnsAllUpdatedFields() throws Exception {
		when(athleteService.updateAthlete(42L,
				new UpdateAthleteRequest("Janusz", "Nowak", 2011, Gender.FEMALE)))
				.thenReturn(new AthleteResponse(42L, "Janusz", "Nowak", 2011, Gender.FEMALE, true));

		mockMvc.perform(put("/api/athletes/42")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":" Janusz ","lastName":" Nowak ","birthYear":2011,"gender":"FEMALE"}
								"""))
				.andExpect(status().isOk())
				.andExpect(content().json("""
						{"id":42,"firstName":"Janusz","lastName":"Nowak","birthYear":2011,
						"gender":"FEMALE","active":true,"trainingGroupId":null,"aliases":[],"pzlaId":null,"canTrain":false}
						""", true));

		verify(athleteService).updateAthlete(42L,
				new UpdateAthleteRequest("Janusz", "Nowak", 2011, Gender.FEMALE));
	}

	@Test
	void distinguishesRemovedFromOmittedTrainingGroupAndRejectsInvalidValues() throws Exception {
		String body = "{\"firstName\":\"Jan\",\"lastName\":\"Nowak\",\"birthYear\":2010,\"gender\":\"MALE\"%s}";
		when(athleteService.updateAthlete(org.mockito.ArgumentMatchers.eq(42L), org.mockito.ArgumentMatchers.any()))
				.thenReturn(new AthleteResponse(42L, "Jan", "Nowak", 2010, Gender.MALE, true));
		for (String group : List.of("", ",\"trainingGroupId\":null", ",\"trainingGroupId\":7")) {
			mockMvc.perform(put("/api/athletes/42").contentType(MediaType.APPLICATION_JSON).content(body.formatted(group)))
					.andExpect(status().isOk());
		}
		var captor = org.mockito.ArgumentCaptor.forClass(UpdateAthleteRequest.class);
		verify(athleteService, org.mockito.Mockito.times(3))
				.updateAthlete(org.mockito.ArgumentMatchers.eq(42L), captor.capture());
		org.junit.jupiter.api.Assertions.assertEquals(List.of(false, true, false),
				captor.getAllValues().stream().map(UpdateAthleteRequest::removesTrainingGroup).toList());
		org.junit.jupiter.api.Assertions.assertEquals(7L, captor.getAllValues().get(2).newTrainingGroupId());

		for (String group : List.of("\"7\"", "1.5", "0", "[]")) {
			mockMvc.perform(put("/api/athletes/42").contentType(MediaType.APPLICATION_JSON)
							.content(body.formatted(",\"trainingGroupId\":" + group)))
					.andExpect(status().isBadRequest());
		}
	}

	@Test
	void updatesOnlyNamesWhenOtherFieldsAreSuppliedUnchanged() throws Exception {
		UpdateAthleteRequest request = new UpdateAthleteRequest("Jan", "Kowalski", 2010, Gender.MALE);
		when(athleteService.updateAthlete(42L, request))
				.thenReturn(new AthleteResponse(42L, "Jan", "Kowalski", 2010, Gender.MALE, true));

		mockMvc.perform(put("/api/athletes/42")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"Jan","lastName":"Kowalski","birthYear":2010,"gender":"MALE"}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.firstName").value("Jan"))
				.andExpect(jsonPath("$.lastName").value("Kowalski"))
				.andExpect(jsonPath("$.birthYear").value(2010))
				.andExpect(jsonPath("$.gender").value("MALE"));
	}

	@Test
	void keepsActiveStateForActiveAndInactiveAthletes() throws Exception {
		UpdateAthleteRequest activeUpdate = new UpdateAthleteRequest("Jan", "Nowak", 2010, Gender.MALE);
		UpdateAthleteRequest inactiveUpdate = new UpdateAthleteRequest("Anna", "Nowak", 2008, Gender.FEMALE);
		when(athleteService.updateAthlete(1L, activeUpdate))
				.thenReturn(new AthleteResponse(1L, "Jan", "Nowak", 2010, Gender.MALE, true));
		when(athleteService.updateAthlete(2L, inactiveUpdate))
				.thenReturn(new AthleteResponse(2L, "Anna", "Nowak", 2008, Gender.FEMALE, false));

		mockMvc.perform(put("/api/athletes/1")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"Jan","lastName":"Nowak","birthYear":2010,"gender":"MALE"}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.active").value(true));
		mockMvc.perform(put("/api/athletes/2")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"Anna","lastName":"Nowak","birthYear":2008,"gender":"FEMALE"}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.active").value(false));
	}

	@Test
	void acceptsBothGenderValuesOnUpdate() throws Exception {
		UpdateAthleteRequest male = new UpdateAthleteRequest("Jan", "Nowak", 2010, Gender.MALE);
		UpdateAthleteRequest female = new UpdateAthleteRequest("Anna", "Nowak", 2008, Gender.FEMALE);
		when(athleteService.updateAthlete(1L, male))
				.thenReturn(new AthleteResponse(1L, "Jan", "Nowak", 2010, Gender.MALE, true));
		when(athleteService.updateAthlete(2L, female))
				.thenReturn(new AthleteResponse(2L, "Anna", "Nowak", 2008, Gender.FEMALE, true));

		mockMvc.perform(put("/api/athletes/1").contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"Jan","lastName":"Nowak","birthYear":2010,"gender":"MALE"}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.gender").value("MALE"));
		mockMvc.perform(put("/api/athletes/2").contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"Anna","lastName":"Nowak","birthYear":2008,"gender":"FEMALE"}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.gender").value("FEMALE"));
	}

	@Test
	void rejectsInvalidUpdateRequests() throws Exception {
		assertUpdateBadRequest(42, """
				{"lastName":"Smith","birthYear":2010,"gender":"MALE"}
				""");
		assertUpdateBadRequest(42, """
				{"firstName":"  ","lastName":"Smith","birthYear":2010,"gender":"MALE"}
				""");
		assertUpdateBadRequest(42, """
				{"firstName":"John","lastName":"Smith","birthYear":2010}
				""");
		assertUpdateBadRequest(42, """
				{"firstName":"John","lastName":"Smith","birthYear":1899,"gender":"MALE"}
				""");
		assertUpdateBadRequest(42, """
				{"firstName":"John","lastName":"Smith","birthYear":%d,"gender":"MALE"}
				""".formatted(Year.now().getValue() + 1));
		assertUpdateBadRequest(42, """
				{"firstName":"John","lastName":"Smith","birthYear":2010,"gender":"OTHER"}
				""");
		String longName = "a".repeat(101);
		assertUpdateBadRequest(42, """
				{"firstName":"%s","lastName":"Smith","birthYear":2010,"gender":"MALE"}
				""".formatted(longName));
		assertUpdateBadRequest(42, """
				{"firstName":"John","lastName":"%s","birthYear":2010,"gender":"MALE"}
				""".formatted(longName));
		assertUpdateBadRequest(42, """
				{"firstName":"John","lastName":"Smith","birthYear":"2010","gender":"MALE"}
				""");
		assertUpdateBadRequest(42, """
				{"firstName":"John","lastName":"Smith","birthYear":2010.5,"gender":"MALE"}
				""");
		assertUpdateBadRequest(0, """
				{"firstName":"John","lastName":"Smith","birthYear":2010,"gender":"MALE"}
				""");
		assertUpdateBadRequest(42, "{\"firstName\":");
	}

	@Test
	void returnsNotFoundAndConflictForUpdateFailures() throws Exception {
		UpdateAthleteRequest request = new UpdateAthleteRequest("John", "Smith", 2010, Gender.MALE);
		when(athleteService.updateAthlete(404L, request)).thenThrow(new AthleteNotFoundException(404L));
		when(athleteService.updateAthlete(409L, request)).thenThrow(new AthleteAlreadyExistsException());

		mockMvc.perform(put("/api/athletes/404").contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"John","lastName":"Smith","birthYear":2010,"gender":"MALE"}
								"""))
				.andExpect(status().isNotFound());
		mockMvc.perform(put("/api/athletes/409").contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"John","lastName":"Smith","birthYear":2010,"gender":"MALE"}
								"""))
				.andExpect(status().isConflict());
	}

	@Test
	void deactivatesAthleteAndReturnsUpdatedResponse() throws Exception {
		ChangeAthleteStatusRequest request = new ChangeAthleteStatusRequest(false);
		when(athleteService.changeAthleteStatus(42L, request))
				.thenReturn(new AthleteResponse(42L, "Jan", "Kowalski", 2010, Gender.MALE, false));

		mockMvc.perform(patch("/api/athletes/42/status")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"active":false}
								"""))
				.andExpect(status().isOk())
				.andExpect(content().json("""
						{"id":42,"firstName":"Jan","lastName":"Kowalski","birthYear":2010,
						"gender":"MALE","active":false,"trainingGroupId":null,"aliases":[],"pzlaId":null,"canTrain":false}
						""", true));

		verify(athleteService).changeAthleteStatus(42L, request);
	}

	@Test
	void activatesAthleteAndAllowsRepeatingCurrentStatus() throws Exception {
		ChangeAthleteStatusRequest activeRequest = new ChangeAthleteStatusRequest(true);
		ChangeAthleteStatusRequest inactiveRequest = new ChangeAthleteStatusRequest(false);
		when(athleteService.changeAthleteStatus(1L, activeRequest))
				.thenReturn(new AthleteResponse(1L, "Jan", "Nowak", 2010, Gender.MALE, true));
		when(athleteService.changeAthleteStatus(2L, activeRequest))
				.thenReturn(new AthleteResponse(2L, "Anna", "Nowak", 2008, Gender.FEMALE, true));
		when(athleteService.changeAthleteStatus(1L, inactiveRequest))
				.thenReturn(new AthleteResponse(1L, "Jan", "Nowak", 2010, Gender.MALE, false));
		when(athleteService.changeAthleteStatus(2L, inactiveRequest))
				.thenReturn(new AthleteResponse(2L, "Anna", "Nowak", 2008, Gender.FEMALE, false));

		mockMvc.perform(patch("/api/athletes/1/status").contentType(MediaType.APPLICATION_JSON)
						.content("{\"active\":true}"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.active").value(true));
		mockMvc.perform(patch("/api/athletes/2/status").contentType(MediaType.APPLICATION_JSON)
						.content("{\"active\":false}"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.active").value(false));
		mockMvc.perform(patch("/api/athletes/1/status").contentType(MediaType.APPLICATION_JSON)
						.content("{\"active\":false}"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.active").value(false));
		mockMvc.perform(patch("/api/athletes/2/status").contentType(MediaType.APPLICATION_JSON)
						.content("{\"active\":true}"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.active").value(true));
	}

	@Test
	void returnsNotFoundForStatusChangeWhenAthleteDoesNotExist() throws Exception {
		when(athleteService.changeAthleteStatus(99L, new ChangeAthleteStatusRequest(false)))
				.thenThrow(new AthleteNotFoundException(99L));

		mockMvc.perform(patch("/api/athletes/99/status")
						.contentType(MediaType.APPLICATION_JSON)
						.content("{\"active\":false}"))
				.andExpect(status().isNotFound())
				.andExpect(jsonPath("$.title").value("Athlete not found"));
	}

	@Test
	void rejectsInvalidStatusChangeIdsAndBodies() throws Exception {
		assertStatusChangeBadRequest("0", "{\"active\":false}");
		assertStatusChangeBadRequest("-1", "{\"active\":false}");
		assertStatusChangeBadRequest("not-a-number", "{\"active\":false}");
		assertStatusChangeBadRequest("1", "{}");
		assertStatusChangeBadRequest("1", "{\"active\":null}");
		assertStatusChangeBadRequest("1", "{\"active\":\"false\"}");
		assertStatusChangeBadRequest("1", "{\"active\":[]}");
		assertStatusChangeBadRequest("1", "{\"active\":");
	}

	@Test
	void emptySearchReturnsAllAthletesIncludingInactiveAsDtos() throws Exception {
		List<AthleteResponse> athletes = List.of(
				new AthleteResponse(1L, "Jan", "Kowalski", 2010, Gender.MALE, true),
				new AthleteResponse(2L, "Anna", "Nowak", 2008, Gender.FEMALE, false));
		when(athleteService.searchAthletes(new SearchAthletesRequest(null, null, null, null, null)))
				.thenReturn(athletes);

		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("{}"))
				.andExpect(status().isOk())
				.andExpect(content().json("""
						[
						  {"id":1,"firstName":"Jan","lastName":"Kowalski","birthYear":2010,
						   "gender":"MALE","active":true,"trainingGroupId":null,"aliases":[],"pzlaId":null,"canTrain":false},
						  {"id":2,"firstName":"Anna","lastName":"Nowak","birthYear":2008,
						   "gender":"FEMALE","active":false,"trainingGroupId":null,"aliases":[],"pzlaId":null,"canTrain":false}
						]
						""", true));

		verify(athleteService).searchAthletes(new SearchAthletesRequest(null, null, null, null, null));
	}

	@Test
	void searchesByPartialFirstName() throws Exception {
		when(athleteService.searchAthletes(new SearchAthletesRequest("ann", null, null, null, null)))
				.thenReturn(List.of(new AthleteResponse(3L, "Anna", "Nowak", 2009, Gender.FEMALE, true)));

		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"ann"}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$[0].firstName").value("Anna"))
				.andExpect(jsonPath("$[0].id").value(3));

		verify(athleteService).searchAthletes(new SearchAthletesRequest("ann", null, null, null, null));
	}

	@Test
	void searchesByPartialLastNameCaseInsensitively() throws Exception {
		when(athleteService.searchAthletes(new SearchAthletesRequest(null, "KOW", null, null, null)))
				.thenReturn(List.of(new AthleteResponse(1L, "Jan", "Kowalski", 2010, Gender.MALE, true)));

		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"lastName":"KOW"}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$[0].lastName").value("Kowalski"));

		verify(athleteService).searchAthletes(new SearchAthletesRequest(null, "KOW", null, null, null));
	}

	@Test
	void trimsTextAndIgnoresEmptyOrWhitespaceCriteria() throws Exception {
		when(athleteService.searchAthletes(new SearchAthletesRequest("Jan", null, null, null, null)))
				.thenReturn(List.of());
		when(athleteService.searchAthletes(new SearchAthletesRequest(null, null, null, null, null)))
				.thenReturn(List.of());

		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"  Jan  ","lastName":"   "}
								"""))
				.andExpect(status().isOk())
				.andExpect(content().json("[]", true));
		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"","lastName":"  "}
								"""))
				.andExpect(status().isOk())
				.andExpect(content().json("[]", true));

		verify(athleteService).searchAthletes(new SearchAthletesRequest("Jan", null, null, null, null));
		verify(athleteService).searchAthletes(new SearchAthletesRequest(null, null, null, null, null));
	}

	@Test
	void filtersByActiveStatusForBothValues() throws Exception {
		when(athleteService.searchAthletes(new SearchAthletesRequest(null, null, true, null, null)))
				.thenReturn(List.of(new AthleteResponse(1L, "Jan", "Kowalski", 2010, Gender.MALE, true)));
		when(athleteService.searchAthletes(new SearchAthletesRequest(null, null, false, null, null)))
				.thenReturn(List.of(new AthleteResponse(2L, "Anna", "Nowak", 2008, Gender.FEMALE, false)));

		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"active":true}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$[0].active").value(true));
		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"active":false}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$[0].active").value(false));
	}

	@Test
	void filtersByBothGenderValues() throws Exception {
		when(athleteService.searchAthletes(new SearchAthletesRequest(null, null, null, Gender.MALE, null)))
				.thenReturn(List.of(new AthleteResponse(1L, "Jan", "Kowalski", 2010, Gender.MALE, true)));
		when(athleteService.searchAthletes(new SearchAthletesRequest(null, null, null, Gender.FEMALE, null)))
				.thenReturn(List.of(new AthleteResponse(2L, "Anna", "Nowak", 2008, Gender.FEMALE, false)));

		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"gender":"MALE"}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$[0].gender").value("MALE"));
		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"gender":"FEMALE"}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$[0].gender").value("FEMALE"));
	}

	@Test
	void combinesAllSearchCriteria() throws Exception {
		SearchAthletesRequest request = new SearchAthletesRequest("Jan", "Kow", true, Gender.MALE, null);
		when(athleteService.searchAthletes(request))
				.thenReturn(List.of(new AthleteResponse(1L, "Jan", "Kowalski", 2010, Gender.MALE, true)));

		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"Jan","lastName":"Kow","active":true,"gender":"MALE"}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$[0].id").value(1));

		verify(athleteService).searchAthletes(request);
	}

	@Test
	void searchesByExactBirthYear() throws Exception {
		SearchAthletesRequest request = new SearchAthletesRequest(null, null, null, null, 2010);
		when(athleteService.searchAthletes(request))
				.thenReturn(List.of(new AthleteResponse(1L, "Jan", "Kowalski", 2010, Gender.MALE, true)));

		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"birthYear":2010}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$[0].birthYear").value(2010));

		verify(athleteService).searchAthletes(request);
	}

	@Test
	void returnsNoResultsForUnmatchedBirthYear() throws Exception {
		when(athleteService.searchAthletes(new SearchAthletesRequest(null, null, null, null, 2001)))
				.thenReturn(List.of());

		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"birthYear":2001}
								"""))
				.andExpect(status().isOk())
				.andExpect(content().json("[]", true));
	}

	@Test
	void combinesBirthYearWithOtherCriteriaUsingAnd() throws Exception {
		SearchAthletesRequest byFirstName = new SearchAthletesRequest("Jan", null, null, null, 2010);
		SearchAthletesRequest byLastName = new SearchAthletesRequest(null, "Kow", null, null, 2010);
		SearchAthletesRequest byGender = new SearchAthletesRequest(null, null, null, Gender.MALE, 2010);
		SearchAthletesRequest byStatus = new SearchAthletesRequest(null, null, true, null, 2010);
		SearchAthletesRequest byMultipleCriteria =
				new SearchAthletesRequest("Jan", "Kow", true, Gender.MALE, 2010);
		AthleteResponse matchingAthlete =
				new AthleteResponse(1L, "Jan", "Kowalski", 2010, Gender.MALE, true);
		when(athleteService.searchAthletes(byFirstName)).thenReturn(List.of(matchingAthlete));
		when(athleteService.searchAthletes(byLastName)).thenReturn(List.of(matchingAthlete));
		when(athleteService.searchAthletes(byGender)).thenReturn(List.of(matchingAthlete));
		when(athleteService.searchAthletes(byStatus)).thenReturn(List.of(matchingAthlete));
		when(athleteService.searchAthletes(byMultipleCriteria)).thenReturn(List.of(matchingAthlete));

		assertSearchReturns(byFirstName, """
				{"firstName":"Jan","birthYear":2010}
				""");
		assertSearchReturns(byLastName, """
				{"lastName":"Kow","birthYear":2010}
				""");
		assertSearchReturns(byGender, """
				{"gender":"MALE","birthYear":2010}
				""");
		assertSearchReturns(byStatus, """
				{"active":true,"birthYear":2010}
				""");
		assertSearchReturns(byMultipleCriteria, """
				{"firstName":"Jan","lastName":"Kow","birthYear":2010,"gender":"MALE","active":true}
				""");
	}

	@Test
	void omittedBirthYearDoesNotRestrictSearchResults() throws Exception {
		SearchAthletesRequest request = new SearchAthletesRequest(null, null, true, Gender.FEMALE, null);
		when(athleteService.searchAthletes(request)).thenReturn(List.of(
				new AthleteResponse(1L, "Anna", "Nowak", 2008, Gender.FEMALE, true),
				new AthleteResponse(2L, "Maria", "Kowal", 2012, Gender.FEMALE, true)));

		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"gender":"FEMALE","active":true}
								"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.length()").value(2))
				.andExpect(jsonPath("$[0].birthYear").value(2008))
				.andExpect(jsonPath("$[1].birthYear").value(2012));

		verify(athleteService).searchAthletes(request);
	}

	@Test
	void rejectsInvalidBirthYearValues() throws Exception {
		assertSearchBadRequest("""
				{"birthYear":1899}
				""");
		assertSearchBadRequest("""
				{"birthYear":%d}
				""".formatted(Year.now().getValue() + 1));
		assertSearchBadRequest("""
				{"birthYear":"2010"}
				""");
		assertSearchBadRequest("""
				{"birthYear":2010.5}
				""");
	}

	@Test
	void returnsEmptyArrayWhenSearchHasNoMatches() throws Exception {
		when(athleteService.searchAthletes(new SearchAthletesRequest("missing", null, null, null, null)))
				.thenReturn(List.of());

		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"missing"}
								"""))
				.andExpect(status().isOk())
				.andExpect(content().json("[]", true));
	}

	@Test
	void rejectsInvalidGenderAndMalformedSearchJson() throws Exception {
		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"gender":"OTHER"}
								"""))
				.andExpect(status().isBadRequest());

		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content("{\"firstName\":"))
				.andExpect(status().isBadRequest());
	}

	@Test
	void retrievesExistingActiveAthleteAsResponseDto() throws Exception {
		when(athleteService.getAthlete(42L)).thenReturn(
				new AthleteResponse(42L, "Jan", "Kowalski", 2010, Gender.MALE, true));

		mockMvc.perform(get("/api/athletes/42"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.id").value(42))
				.andExpect(jsonPath("$.firstName").value("Jan"))
				.andExpect(jsonPath("$.lastName").value("Kowalski"))
				.andExpect(jsonPath("$.birthYear").value(2010))
				.andExpect(jsonPath("$.gender").value("MALE"))
				.andExpect(jsonPath("$.active").value(true))
				.andExpect(content().json("""
						{"id":42,"firstName":"Jan","lastName":"Kowalski","birthYear":2010,
						"gender":"MALE","active":true,"trainingGroupId":null,"aliases":[],"pzlaId":null,"canTrain":false}
						""", true));

		verify(athleteService).getAthlete(42L);
	}

	@Test
	void retrievesExistingInactiveAthlete() throws Exception {
		when(athleteService.getAthlete(7L)).thenReturn(
				new AthleteResponse(7L, "Anna", "Nowak", 2008, Gender.FEMALE, false));

		mockMvc.perform(get("/api/athletes/7"))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.id").value(7))
				.andExpect(jsonPath("$.firstName").value("Anna"))
				.andExpect(jsonPath("$.lastName").value("Nowak"))
				.andExpect(jsonPath("$.birthYear").value(2008))
				.andExpect(jsonPath("$.gender").value("FEMALE"))
				.andExpect(jsonPath("$.active").value(false));
	}

	@Test
	void returnsNotFoundWhenAthleteDoesNotExist() throws Exception {
		when(athleteService.getAthlete(99L)).thenThrow(new AthleteNotFoundException(99L));

		mockMvc.perform(get("/api/athletes/99"))
				.andExpect(status().isNotFound())
				.andExpect(jsonPath("$.title").value("Athlete not found"));
	}

	@Test
	void rejectsInvalidAthleteIds() throws Exception {
		assertInvalidAthleteId("0");
		assertInvalidAthleteId("-1");
		assertInvalidAthleteId("not-a-number");
		assertInvalidAthleteId("9223372036854775808");
	}

	@Test
	void createsAthleteAndReturnsLocation() throws Exception {
		when(athleteService.createAthlete(any(CreateAthleteRequest.class))).thenReturn(
				new AthleteResponse(42L, "John", "Smith", 2010, Gender.MALE, true));

		mockMvc.perform(post("/api/athletes")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"  John  ","lastName":" Smith ","birthYear":2010,
								"gender":"MALE","id":999,"active":false}
								"""))
				.andExpect(status().isCreated())
				.andExpect(header().string("Location", "/api/athletes/42"))
				.andExpect(jsonPath("$.id").value(42))
				.andExpect(jsonPath("$.firstName").value("John"))
				.andExpect(jsonPath("$.lastName").value("Smith"))
				.andExpect(jsonPath("$.active").value(true));

		verify(athleteService).createAthlete(new CreateAthleteRequest("John", "Smith", 2010, Gender.MALE));
	}

	@Test
	void rejectsMissingOrBlankFields() throws Exception {
		assertBadRequest("""
				{"lastName":"Smith","birthYear":2010,"gender":"MALE"}
				""");
		assertBadRequest("""
				{"firstName":"   ","lastName":"Smith","birthYear":2010,"gender":"MALE"}
				""");
		assertBadRequest("""
				{"firstName":"John","lastName":"Smith","gender":"MALE"}
				""");
		assertBadRequest("""
				{"firstName":"John","lastName":"Smith","birthYear":2010}
				""");
	}

	@Test
	void validatesAliasesAndReturnsConflictWithoutExposingInternalDetails() throws Exception {
		assertBadRequest("""
				{"firstName":"John","lastName":"Smith","birthYear":2010,"gender":"MALE","aliases":[" "]}
				""");
		assertBadRequest("""
				{"firstName":"John","lastName":"Smith","birthYear":2010,"gender":"MALE","aliases":[null]}
				""");
		assertBadRequest("""
				{"firstName":"John","lastName":"Smith","birthYear":2010,"gender":"MALE","aliases":["%s"]}
				""".formatted("x".repeat(256)));
		when(athleteService.createAthlete(any(CreateAthleteRequest.class)))
				.thenThrow(new AthleteAliasConflictException());
		mockMvc.perform(post("/api/athletes")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"John","lastName":"Smith","birthYear":2010,"gender":"MALE",
								 "aliases":["John"]}
								"""))
				.andExpect(status().isConflict())
				.andExpect(jsonPath("$.title").value("Athlete alias conflict"));
	}

	@Test
	void rejectsNamesLongerThanOneHundredCharacters() throws Exception {
		String name = "a".repeat(101);
		assertBadRequest("""
				{"firstName":"%s","lastName":"Smith","birthYear":2010,"gender":"MALE"}
				""".formatted(name));
		assertBadRequest("""
				{"firstName":"John","lastName":"%s","birthYear":2010,"gender":"MALE"}
				""".formatted(name));
	}

	@Test
	void rejectsBirthYearsOutsideTheAllowedRange() throws Exception {
		assertBadRequest("""
				{"firstName":"John","lastName":"Smith","birthYear":1899,"gender":"MALE"}
				""");
		assertBadRequest("""
				{"firstName":"John","lastName":"Smith","birthYear":"2010","gender":"MALE"}
				""");
		assertBadRequest("""
				{"firstName":"John","lastName":"Smith","birthYear":2010.5,"gender":"MALE"}
				""");
		assertBadRequest("""
				{"firstName":"John","lastName":"Smith","birthYear":%d,"gender":"MALE"}
				""".formatted(Year.now().getValue() + 1));
	}

	@Test
	void acceptsTheCurrentCalendarYear() throws Exception {
		when(athleteService.createAthlete(any(CreateAthleteRequest.class))).thenReturn(
				new AthleteResponse(42L, "John", "Smith", Year.now().getValue(), Gender.MALE, true));

		mockMvc.perform(post("/api/athletes")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"John","lastName":"Smith","birthYear":%d,"gender":"MALE"}
								""".formatted(Year.now().getValue())))
				.andExpect(status().isCreated());
	}

	@Test
	void rejectsInvalidGender() throws Exception {
		assertBadRequest("""
				{"firstName":"John","lastName":"Smith","birthYear":2010,"gender":"OTHER"}
				""");
	}

	@Test
	void returnsConflictForDuplicateAthlete() throws Exception {
		when(athleteService.createAthlete(any(CreateAthleteRequest.class)))
				.thenThrow(new AthleteAlreadyExistsException());

		mockMvc.perform(post("/api/athletes")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"firstName":"John","lastName":"Smith","birthYear":2010,"gender":"MALE"}
								"""))
				.andExpect(status().isConflict())
				.andExpect(jsonPath("$.title").value("Athlete already exists"));
	}

	private void assertBadRequest(String request) throws Exception {
		mockMvc.perform(post("/api/athletes")
						.contentType(MediaType.APPLICATION_JSON)
						.content(request))
				.andExpect(status().isBadRequest());
	}

	private void assertInvalidAthleteId(String id) throws Exception {
		mockMvc.perform(get("/api/athletes/{id}", id))
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.title").value("Invalid athlete ID"));
	}

	private void assertSearchReturns(SearchAthletesRequest request, String json) throws Exception {
		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content(json))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$[0].birthYear").value(2010));
		verify(athleteService).searchAthletes(request);
	}

	private void assertSearchBadRequest(String json) throws Exception {
		mockMvc.perform(post("/api/athletes/search")
						.contentType(MediaType.APPLICATION_JSON)
						.content(json))
				.andExpect(status().isBadRequest());
	}

	private void assertUpdateBadRequest(long id, String json) throws Exception {
		mockMvc.perform(put("/api/athletes/{id}", id)
						.contentType(MediaType.APPLICATION_JSON)
						.content(json))
				.andExpect(status().isBadRequest());
	}

	private void assertStatusChangeBadRequest(String id, String json) throws Exception {
		mockMvc.perform(patch("/api/athletes/{id}/status", id)
						.contentType(MediaType.APPLICATION_JSON)
						.content(json))
				.andExpect(status().isBadRequest());
	}
}
