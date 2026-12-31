package pl.tfhub.api.testingsession.exception;

/** The request is not valid. The message is shown to the coach, so it is in Polish. */
public class InvalidTestingSessionRequestException extends RuntimeException {

	public InvalidTestingSessionRequestException(String message) {
		super(message);
	}
}
