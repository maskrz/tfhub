package pl.tfhub.api.testingsession.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Optional;
import org.springframework.stereotype.Service;
import pl.tfhub.api.testingsession.enums.TestingProtocol;

@Service
public class TestingResultCalculator {

	public Optional<BigDecimal> calculate(TestingProtocol protocol, List<ContactMatMeasurement> accepted) {
		if (protocol == null || accepted == null) {
			throw new IllegalArgumentException("Protocol and accepted measurements are required");
		}
		if (accepted.stream().anyMatch(value -> value == null
				|| value.protocol() != protocol || !value.canAccept())) {
			throw new IllegalArgumentException("Accepted measurements must be valid for the session protocol");
		}
		Optional<BigDecimal> selected = accepted.stream().map(ContactMatMeasurement::metric)
				.reduce((left, right) -> protocol == TestingProtocol.POGO
						? left.min(right) : left.max(right));
		return selected.map(value -> {
			BigDecimal inTestUnit = protocol == TestingProtocol.POGO ? value.movePointLeft(3) : value;
			BigDecimal rounded = inTestUnit.setScale(3, RoundingMode.HALF_UP);
			if (rounded.signum() <= 0 || rounded.precision() > 12) {
				throw new IllegalArgumentException("Final result cannot be represented in NUMERIC(12,3)");
			}
			return rounded;
		});
	}
}
