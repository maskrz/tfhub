package pl.tfhub.api.result.dto.response;

import java.util.List;

/** Results of the requested groups of one date and test, and the number of all matching results. */
public record ResultPageResponse(List<ResultResponse> results, long total) {
}
