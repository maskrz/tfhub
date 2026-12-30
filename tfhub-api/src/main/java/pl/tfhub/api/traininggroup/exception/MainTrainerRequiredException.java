package pl.tfhub.api.traininggroup.exception;

import java.util.List;

public class MainTrainerRequiredException extends RuntimeException {

	public MainTrainerRequiredException(List<String> groupNames) {
		super("Choose another main trainer first for: " + String.join(", ", groupNames));
	}
}
