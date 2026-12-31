import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TestingSessionsApiService } from './testing-sessions-api.service';

describe('TestingSessionsApiService', () => {
  it('deletes the selected session', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(TestingSessionsApiService).delete(42).subscribe();
    const request = http.expectOne('/api/testing-sessions/42');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });
    http.verify();
  });

  it('sends a free-text participant without an athlete ID', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(TestingSessionsApiService).addGuest(42, 'Jan Gość').subscribe();
    const request = http.expectOne('/api/testing-sessions/42/participants');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ guestName: 'Jan Gość' });
    request.flush({});
    http.verify();
  });
});
