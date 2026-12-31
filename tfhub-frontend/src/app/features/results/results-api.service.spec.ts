import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  CreateMultipleResultsRequest,
  CreateMultipleResultsResponse,
  CreateResultRequest,
  ResultFilters,
  ResultPage,
  ResultResponse,
  UpdateResultRequest,
} from './result.model';
import { ResultsApiService } from './results-api.service';

describe('ResultsApiService', () => {
  let service: ResultsApiService;
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), ResultsApiService],
    });
    service = TestBed.inject(ResultsApiService);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpTesting.verify());

  const noFilters: ResultFilters = {
    query: '',
    athleteId: '',
    testId: '',
    fromDate: '',
    toDate: '',
    type: '',
    groupIds: [],
    oldestFirst: false,
  };

  it('asks for one part of the list and leaves out unused filters', () => {
    let actual: ResultPage | undefined;
    service.search(noFilters, 20, 40).subscribe((page) => (actual = page));

    const request = httpTesting.expectOne((candidate) => candidate.url === '/api/results');
    expect(request.request.params.toString()).toBe('offset=20&limit=40&oldestFirst=false');
    request.flush({ results: [], total: 61 });
    expect(actual).toEqual({ results: [], total: 61 });
  });

  it('sends every used filter', () => {
    service
      .search(
        {
          query: 'anna',
          athleteId: '2',
          testId: '3',
          fromDate: '2025-01-01',
          toDate: '2025-02-01',
          type: 'TRAINING',
          groupIds: [4, 5],
          oldestFirst: true,
        },
        0,
        20,
      )
      .subscribe();

    const request = httpTesting.expectOne((candidate) => candidate.url === '/api/results');
    expect(request.request.params.toString()).toBe(
      'offset=0&limit=20&oldestFirst=true&query=anna&athleteId=2&testId=3' +
        '&fromDate=2025-01-01&toDate=2025-02-01&type=TRAINING&groupIds=4&groupIds=5',
    );
    request.flush({ results: [], total: 0 });
  });

  it('creates a result using the backend request DTO and POST endpoint', () => {
    const requestBody: CreateResultRequest = {
      athleteId: 2,
      testId: 3,
      resultDate: '2025-02-01',
      value: 7.25,
      type: 'TRAINING',
    };
    const response: ResultResponse = {
      id: 8,
      ...requestBody,
      testName: 'Bieg',
      unit: 's',
    };
    let actual: ResultResponse | undefined;

    service.createResult(requestBody).subscribe((result) => (actual = result));

    const request = httpTesting.expectOne('/api/results');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(requestBody);
    request.flush(response, { status: 201, statusText: 'Created' });

    expect(actual).toEqual(response);
  });

  it('updates a result using the backend request DTO and PUT endpoint', () => {
    const requestBody: UpdateResultRequest = {
      athleteId: 2,
      testId: 3,
      resultDate: '2025-02-01',
      value: 7.25,
      type: 'TRAINING',
    };
    const response: ResultResponse = { id: 8, ...requestBody, testName: 'Bieg', unit: 's' };
    let actual: ResultResponse | undefined;

    service.updateResult(8, requestBody).subscribe((result) => (actual = result));

    const request = httpTesting.expectOne('/api/results/8');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual(requestBody);
    request.flush(response);

    expect(actual).toEqual(response);
  });

  it('deletes a result using the backend DELETE endpoint and expects no response body', () => {
    let completed = false;

    service.deleteResult(12).subscribe(() => (completed = true));

    const request = httpTesting.expectOne('/api/results/12');
    expect(request.request.method).toBe('DELETE');
    expect(request.request.body).toBeNull();
    request.flush(null, { status: 204, statusText: 'No Content' });

    expect(completed).toBe(true);
  });

  it('creates multiple results in one request using the batch endpoint and DTO', () => {
    const requestBody: CreateMultipleResultsRequest = {
      testId: 3,
      resultDate: '2025-02-01',
      type: 'TRAINING',
      results: [
        { athleteId: 2, value: 7.25 },
        { athleteId: 4, value: 6.5 },
      ],
    };
    const response: CreateMultipleResultsResponse = {
      createdCount: 2,
      results: [
        {
          id: 8,
          athleteId: 2,
          testId: 3,
          resultDate: '2025-02-01',
          value: 7.25,
          type: 'TRAINING',
          testName: 'Bieg',
          unit: 's',
        },
        {
          id: 9,
          athleteId: 4,
          testId: 3,
          resultDate: '2025-02-01',
          value: 6.5,
          type: 'TRAINING',
          testName: 'Bieg',
          unit: 's',
        },
      ],
    };
    let actual: CreateMultipleResultsResponse | undefined;

    service.createMultipleResults(requestBody).subscribe((result) => (actual = result));

    const request = httpTesting.expectOne('/api/results/batch');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(requestBody);
    request.flush(response, { status: 201, statusText: 'Created' });

    expect(actual).toEqual(response);
  });
});
