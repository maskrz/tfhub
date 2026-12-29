package pl.tfhub.api.testingsession.service;

import java.math.BigDecimal;
import pl.tfhub.api.testingsession.enums.TestingProtocol;

public record ContactMatMeasurement(
		String originalJson,
		String deviceResultId,
		TestingProtocol protocol,
		String status,
		boolean simulated,
		Integer completedJumps,
		boolean completePogoSeries,
		BigDecimal metric) {

	public boolean canAccept() {
		return "VALID".equals(status)
				&& metric != null
				&& metric.signum() > 0
				&& (protocol != TestingProtocol.POGO || (Integer.valueOf(10).equals(completedJumps) && completePogoSeries));
	}
}
