package pl.tfhub.api.test.enums;

public enum TestCategory {
	TIME("s"),
	DISTANCE("m"),
	SPEED("m/s");

	private final String unit;

	TestCategory(String unit) {
		this.unit = unit;
	}

	/** The only unit in which results of this category make sense. */
	public String unit() {
		return unit;
	}
}
