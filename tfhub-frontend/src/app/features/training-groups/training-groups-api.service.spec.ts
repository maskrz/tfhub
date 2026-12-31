import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TrainingGroupsApiService } from './training-groups-api.service';

describe('TrainingGroupsApiService', () => {
  let service: TrainingGroupsApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(TrainingGroupsApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('uses the existing accessible endpoint and the management CRUD endpoints', () => {
    const body = { name: 'Sprint', trainerIds: [2], mainTrainerId: 2 };
    const group = { id: 1, name: 'Sprint', mainTrainerId: 2, trainers: [] };
    service.getAccessible().subscribe();
    const accessible = http.expectOne('/api/training-groups/accessible');
    expect(accessible.request.method).toBe('GET');
    accessible.flush([{ id: 1, name: 'Sprint' }]);
    service.getAssigned().subscribe();
    http.expectOne('/api/training-groups/assigned').flush([{ id: 1, name: 'Sprint' }]);

    service.getAll().subscribe();
    http.expectOne('/api/training-groups').flush([group]);
    service.create(body).subscribe();
    const create = http.expectOne('/api/training-groups');
    expect(create.request.method).toBe('POST');
    expect(create.request.body).toEqual(body);
    create.flush(group);
    service.update(1, body).subscribe();
    const update = http.expectOne('/api/training-groups/1');
    expect(update.request.method).toBe('PUT');
    expect(update.request.body).toEqual(body);
    update.flush(group);
    service.delete(1).subscribe();
    const remove = http.expectOne('/api/training-groups/1');
    expect(remove.request.method).toBe('DELETE');
    remove.flush(null);
  });
});
