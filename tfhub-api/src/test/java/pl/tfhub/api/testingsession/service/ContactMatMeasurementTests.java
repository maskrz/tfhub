package pl.tfhub.api.testingsession.service;

import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;
import pl.tfhub.api.testingsession.enums.TestingProtocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ContactMatMeasurementTests {

	private final ContactMatMeasurementParser parser = new ContactMatMeasurementParser();
	private final TestingResultCalculator calculator = new TestingResultCalculator();

	@Test
	void retainsOriginalPayloadAndExactDecimalPrecision() {
		String raw = result("CMJ", "VALID", false, "\"jump_height_m\":0.123456789012345678901");
		ContactMatMeasurement measurement = parser.parse(raw, TestingProtocol.CMJ);

		assertEquals(raw, measurement.originalJson());
		assertEquals("fedcba9876543210", measurement.deviceResultId());
		assertEquals(new BigDecimal("0.123456789012345678901"), measurement.metric());
		assertTrue(measurement.canAccept());
	}

	@Test
	void selectsMaximumForCmjAndDropJump() {
		ContactMatMeasurement cmj1 = parse(TestingProtocol.CMJ, "\"jump_height_m\":0.12349");
		ContactMatMeasurement cmj2 = parse(TestingProtocol.CMJ, "\"jump_height_m\":0.12350");
		ContactMatMeasurement dj1 = parse(TestingProtocol.DJ, "\"rsi\":1.2344");
		ContactMatMeasurement dj2 = parse(TestingProtocol.DJ, "\"rsi\":1.2345");

		assertEquals(new BigDecimal("0.124"), calculator.calculate(TestingProtocol.CMJ, List.of(cmj1, cmj2)).orElseThrow());
		assertEquals(new BigDecimal("1.235"), calculator.calculate(TestingProtocol.DJ, List.of(dj1, dj2)).orElseThrow());
	}

	@Test
	void selectsMinimumPogoSeriesAndConvertsMillisecondsToSeconds() {
		ContactMatMeasurement slower = parse(TestingProtocol.POGO,
				"\"completed_jumps\":10,\"jumps\":[{},{},{},{},{},{},{},{},{},{}],\"average_contact_time_ms\":245.75");
		ContactMatMeasurement faster = parse(TestingProtocol.POGO,
				"\"completed_jumps\":10,\"jumps\":[{},{},{},{},{},{},{},{},{},{}],\"average_contact_time_ms\":123.5");

		assertEquals(new BigDecimal("0.124"), calculator.calculate(TestingProtocol.POGO, List.of(slower, faster)).orElseThrow());
		assertTrue(calculator.calculate(TestingProtocol.CMJ, List.of()).isEmpty());
	}

	@Test
	void retainsButCannotAcceptIncompleteInvalidOrCancelledMeasurements() {
		ContactMatMeasurement incomplete = parse(TestingProtocol.POGO,
				"\"completed_jumps\":9,\"average_contact_time_ms\":100");
		ContactMatMeasurement invalid = parser.parse(result("CMJ", "INVALID", false, "\"reason_code\":4"),
				TestingProtocol.CMJ);
		ContactMatMeasurement cancelled = parser.parse(result("CMJ", "CANCELLED", false, "\"reason_code\":0"),
				TestingProtocol.CMJ);
		ContactMatMeasurement simulatedInvalid = parser.parse(result("CMJ", "INVALID", true, "\"jump_height_m\":0.3"),
				TestingProtocol.CMJ);
		ContactMatMeasurement simulatedIncomplete = parser.parse(result("POGO", "VALID", true,
				"\"completed_jumps\":9,\"average_contact_time_ms\":100"), TestingProtocol.POGO);
		ContactMatMeasurement missingJumpRecords = parse(TestingProtocol.POGO,
				"\"completed_jumps\":10,\"jumps\":[{}],\"average_contact_time_ms\":100");

		assertFalse(incomplete.canAccept());
		assertFalse(invalid.canAccept());
		assertFalse(cancelled.canAccept());
		assertFalse(simulatedInvalid.canAccept());
		assertFalse(simulatedIncomplete.canAccept());
		assertFalse(missingJumpRecords.canAccept());
		assertThrows(IllegalArgumentException.class,
				() -> calculator.calculate(TestingProtocol.POGO, List.of(incomplete)));
	}

	@Test
	void acceptsValidSimulatedMeasurementsAndCalculatesTheirResults() {
		ContactMatMeasurement simulated = parser.parse(result("CMJ", "VALID", true,
				"\"flight_time_ms\":400.000,\"jump_height_m\":0.196133"), TestingProtocol.CMJ);

		assertTrue(simulated.simulated());
		assertTrue(simulated.canAccept());
		assertEquals(new BigDecimal("0.196"), calculator.calculate(TestingProtocol.CMJ, List.of(simulated)).orElseThrow());
	}

	@Test
	void rejectsMalformedEnvelopeAndProtocolMismatch() {
		String raw = result("DJ", "VALID", false, "\"rsi\":1.2");
		assertThrows(IllegalArgumentException.class, () -> parser.parse(raw, TestingProtocol.CMJ));
		assertThrows(IllegalArgumentException.class, () -> parser.parse(raw + " {}", TestingProtocol.DJ));
		assertThrows(IllegalArgumentException.class, () -> parser.parse(
				raw.replace("\"status\":\"VALID\"", "\"status\":\"VALID\",\"status\":\"INVALID\""),
				TestingProtocol.DJ));
		assertThrows(IllegalArgumentException.class, () -> parser.parse(
				raw.replace("fedcba9876543210", "0000000000000000"), TestingProtocol.DJ));
		assertThrows(IllegalArgumentException.class, () -> parser.parse(
				raw.replace("\"v\":1", "\"v\":4294967297"), TestingProtocol.DJ));
	}

	@Test
	void rejectsValuesThatWouldRoundToZeroOrExceedResultColumn() {
		ContactMatMeasurement tiny = parse(TestingProtocol.CMJ, "\"jump_height_m\":0.0001");
		ContactMatMeasurement huge = parse(TestingProtocol.CMJ, "\"jump_height_m\":999999999.9995");

		assertThrows(IllegalArgumentException.class, () -> calculator.calculate(TestingProtocol.CMJ, List.of(tiny)));
		assertThrows(IllegalArgumentException.class, () -> calculator.calculate(TestingProtocol.CMJ, List.of(huge)));
	}

	private ContactMatMeasurement parse(TestingProtocol protocol, String fields) {
		return parser.parse(result(protocol.name(), "VALID", false, fields), protocol);
	}

	private String result(String protocol, String status, boolean simulated, String fields) {
		return "{\"v\":1,\"type\":\"result\",\"id\":\"fedcba9876543210\",\"test\":\""
				+ protocol + "\",\"status\":\"" + status + "\",\"simulated\":" + simulated + "," + fields + "}";
	}
}
