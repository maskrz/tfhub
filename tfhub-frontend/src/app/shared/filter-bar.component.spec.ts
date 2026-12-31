import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FilterBarComponent } from './filter-bar.component';
import {
  ActiveFilter,
  StatusFilterComponent,
  matchesActiveFilter,
} from './status-filter.component';

@Component({
  imports: [FilterBarComponent, StatusFilterComponent],
  template: `
    <app-filter-bar
      [searchLabel]="label()"
      [(query)]="query"
      [activeCount]="count()"
      [groupActive]="true"
    >
      <span filterGroup id="group">Grupa</span>
      <app-status-filter [(value)]="status" />
    </app-filter-bar>
  `,
})
class Host {
  readonly label = signal<string | undefined>('Szukaj testu');
  readonly count = signal<number | undefined>(0);
  readonly query = signal('');
  readonly status = signal<ActiveFilter>('true');
}

describe('FilterBarComponent', () => {
  function create() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return { fixture, host: fixture.componentInstance, root: fixture.nativeElement as HTMLElement };
  }

  it('opens the other filters with a button and keeps the group outside of them', () => {
    const { fixture, root } = create();
    const button = root.querySelector('button')!;
    const panel = root.querySelector('.panel')!;
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(getComputedStyle(panel).display).toBe('none');
    expect(panel.querySelector('#group')).toBeNull();
    expect(panel.querySelector('select')).not.toBeNull();

    button.click();
    fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(getComputedStyle(panel).display).toBe('grid');
  });

  it('counts the group only on a phone, where it is hidden too', () => {
    const { fixture, host, root } = create();
    expect(root.querySelector('.count--wide')).toBeNull();
    expect(root.querySelector('.count--phone')?.textContent).toBe('(1)');
    host.count.set(2);
    fixture.detectChanges();
    expect(root.querySelector('.count--wide')?.textContent).toBe('(2)');
    expect(root.querySelector('.count--phone')?.textContent).toBe('(3)');
  });

  it('passes the search on and leaves out the search or the button when they are not used', () => {
    const { fixture, host, root } = create();
    const input = root.querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(input.getAttribute('aria-label')).toBe('Szukaj testu');
    input.value = 'skok';
    input.dispatchEvent(new Event('input'));
    expect(host.query()).toBe('skok');

    host.label.set(undefined);
    host.count.set(undefined);
    fixture.detectChanges();
    expect(root.querySelector('input[type="search"]')).toBeNull();
    expect(root.querySelector('button')).toBeNull();
  });

  it('shows and changes the chosen status', () => {
    const { host, root } = create();
    const select = root.querySelector('select')!;
    expect(select.value).toBe('true');
    select.value = '';
    select.dispatchEvent(new Event('change'));
    expect(host.status()).toBe('');
    expect([
      matchesActiveFilter('', false),
      matchesActiveFilter('true', false),
      matchesActiveFilter('false', false),
    ]).toEqual([true, false, true]);
  });
});
