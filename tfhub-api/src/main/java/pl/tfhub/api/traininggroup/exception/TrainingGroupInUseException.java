package pl.tfhub.api.traininggroup.exception;

public class TrainingGroupInUseException extends RuntimeException {

	public TrainingGroupInUseException() {
		super("The training group is referenced by other records");
	}
}
