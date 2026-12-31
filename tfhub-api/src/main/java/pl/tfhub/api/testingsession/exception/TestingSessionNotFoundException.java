package pl.tfhub.api.testingsession.exception;

/** Also used for a session that the user may not see. */
public class TestingSessionNotFoundException extends RuntimeException {

	public TestingSessionNotFoundException() {
		super("Nie znaleziono danych sesji testowej.");
	}
}
