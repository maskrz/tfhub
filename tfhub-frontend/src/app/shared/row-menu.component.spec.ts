import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RowMenuComponent } from './row-menu.component';

@Component({
  imports: [RowMenuComponent],
  template: `
    <app-row-menu label="Więcej akcji: Sprint">
      <button type="button" class="row-menu-item" (click)="chosen = chosen + 1">Usuń</button>
    </app-row-menu>
    <p>Poza menu</p>
  `,
})
class HostComponent {
  chosen = 0;
}

describe('RowMenuComponent', () => {
  function setup() {
    const fixture = TestBed.createComponent(HostComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const trigger = host.querySelector('.trigger') as HTMLButtonElement;
    const item = () => host.querySelector('.row-menu-item') as HTMLButtonElement | null;
    const open = () => {
      trigger.click();
      fixture.detectChanges();
    };
    return { fixture, host, trigger, item, open };
  }

  it('shows the actions only when open', () => {
    const { trigger, item, open } = setup();
    expect(trigger.getAttribute('aria-label')).toBe('Więcej akcji: Sprint');
    expect(item()).toBeNull();
    open();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(item()).toBeTruthy();
    open();
    expect(item()).toBeNull();
  });

  it('runs the chosen action, closes and keeps focus on its button', () => {
    const { fixture, trigger, item, open } = setup();
    open();
    item()?.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.chosen).toBe(1);
    expect(item()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('stays open when a scroll event arrives without movement', () => {
    const { fixture, item, open } = setup();
    open();
    window.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(item()).toBeTruthy();
  });

  it('opens towards the middle of the screen', () => {
    const { host, trigger, open } = setup();
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(400);
    vi.spyOn(trigger, 'getBoundingClientRect')
      .mockReturnValueOnce({ left: 16, right: 170, top: 0, bottom: 40 } as DOMRect)
      .mockReturnValueOnce({ left: 330, right: 376, top: 0, bottom: 40 } as DOMRect);
    const panel = () => host.querySelector('.panel') as HTMLElement;

    open();
    expect([panel().style.left, panel().style.right]).toEqual(['16px', '']);
    open();
    open();
    expect([panel().style.left, panel().style.right]).toEqual(['', '24px']);
    vi.restoreAllMocks();
  });

  it('closes on Escape, on a click elsewhere and on scrolling', () => {
    const { fixture, host, trigger, item, open } = setup();
    for (const close of [
      () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })),
      () => (host.querySelector('p') as HTMLElement).click(),
      () => {
        vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValueOnce({ top: 200 } as DOMRect);
        window.dispatchEvent(new Event('scroll'));
      },
    ]) {
      open();
      expect(item()).toBeTruthy();
      close();
      fixture.detectChanges();
      expect(item()).toBeNull();
    }
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('RowMenuComponent with text', () => {
  it('shows the text instead of the dots and keeps the full accessible name', () => {
    const fixture = TestBed.createComponent(RowMenuComponent);
    fixture.componentRef.setInput('label', 'Importuj trening');
    fixture.componentRef.setInput('text', 'Importuj');
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    expect(button.textContent).toContain('Importuj');
    expect(button.getAttribute('aria-label')).toBe('Importuj trening');
    expect(button.querySelector('svg')).toBeNull();
  });
});
