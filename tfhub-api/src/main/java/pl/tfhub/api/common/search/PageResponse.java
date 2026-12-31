package pl.tfhub.api.common.search;

import java.util.List;

/** The requested part of a list, and the number of all matching items. */
public record PageResponse<T>(List<T> items, long total) {
}
