package pl.tfhub.api.test.exception;

/** The unit, category or contact mat code of a test is not valid. */
public class InvalidTestDefinitionException extends RuntimeException {

	public InvalidTestDefinitionException(String message) {
		super(message);
	}
}
