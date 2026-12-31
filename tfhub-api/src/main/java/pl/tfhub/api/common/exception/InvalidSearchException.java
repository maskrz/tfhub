package pl.tfhub.api.common.exception;

/** A list was asked for an impossible part or range of dates. */
public class InvalidSearchException extends RuntimeException {

	public InvalidSearchException() {
		super("Invalid search parameters");
	}
}
