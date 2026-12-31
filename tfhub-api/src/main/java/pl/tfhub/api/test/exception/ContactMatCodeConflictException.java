package pl.tfhub.api.test.exception;

/** The contact mat code does not fit the test or belongs to another one. */
public class ContactMatCodeConflictException extends RuntimeException {

	public ContactMatCodeConflictException(String message) {
		super(message);
	}
}
