import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { trainingReturnLink } from './training-return-link';

@Component({ template: '' })
class OtherPage {}

@Component({ template: '' })
class FormPage {
  readonly back = trainingReturnLink();
}

describe('trainingReturnLink', () => {
  it.each([
    ['/trainings/5', '/trainings/5', '← Wróć do treningu'],
    ['/trainings', '/trainings', '← Wróć do treningów'],
    ['/dashboard', '/dashboard', '← Wróć do panelu głównego'],
    ['/', '/dashboard', '← Wróć do panelu głównego'],
    ['/results', '/trainings', '← Wróć do treningów'],
    [null, '/trainings', '← Wróć do treningów'],
  ])('leads back from %s to %s', async (previous, url, label) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'trainings/:id/edit', component: FormPage },
          { path: '**', component: OtherPage },
        ]),
      ],
    });
    const harness = await RouterTestingHarness.create();
    if (previous) await harness.navigateByUrl(previous);
    const page = await harness.navigateByUrl('/trainings/5/edit', FormPage);
    expect(page.back).toEqual({ url, label });
  });
});
