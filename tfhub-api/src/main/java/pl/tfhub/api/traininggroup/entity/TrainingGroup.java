package pl.tfhub.api.traininggroup.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "training_groups")
public class TrainingGroup {

	@Id
	@GeneratedValue(strategy = GenerationType.IDENTITY)
	private Long id;

	@Column(nullable = false, length = 150)
	private String name;

	@Column(name = "main_trainer_id", nullable = false)
	private Long mainTrainerId;

	protected TrainingGroup() {
	}

	public TrainingGroup(String name, Long mainTrainerId) {
		update(name, mainTrainerId);
	}

	public void update(String name, Long mainTrainerId) {
		this.name = name;
		this.mainTrainerId = mainTrainerId;
	}

	public Long getId() {
		return id;
	}

	public String getName() {
		return name;
	}

	public Long getMainTrainerId() {
		return mainTrainerId;
	}
}
