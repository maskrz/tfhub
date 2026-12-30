package pl.tfhub.api.competition.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import pl.tfhub.api.competition.enums.CompetitionResultSource;
import pl.tfhub.api.competition.repository.CompetitionResultRepository;

/** Kept apart from the other competition services because they depend on the athlete module, which uses this one. */
@Service
public class ImportedCompetitionResultService {

	private final CompetitionResultRepository resultRepository;

	public ImportedCompetitionResultService(CompetitionResultRepository resultRepository) {
		this.resultRepository = resultRepository;
	}

	/** Deletes results imported from PZLA and keeps manual ones. The caller checks access to the athlete. */
	@Transactional(propagation = Propagation.MANDATORY)
	public int deleteImportedResults(long athleteId) {
		return resultRepository.deleteByAthleteIdAndSource(athleteId, CompetitionResultSource.PZLA);
	}
}
