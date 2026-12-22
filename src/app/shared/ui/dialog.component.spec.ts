import { Component, signal } from '@angular/core';
import { DEFAULT_DIALOG_CONFIG, DialogConfig } from '@angular/cdk/dialog';
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withRouterConfig } from '@angular/router';
import { DialogComponent } from './dialog.component';

@Component({
  imports: [DialogComponent],
  template: `
    <button id="open-dialog" (click)="visible.set(true)">Open dialog</button>
    <app-dialog
      [(visible)]="visible"
      header="Edit settings"
      [closable]="closable()"
      [unsaved]="unsaved()"
      [error]="error()"
      (onHide)="closed = closed + 1"
    >
      <label for="dialog-name">Name</label><input id="dialog-name" />
      <button (click)="visible.set(false)">Done</button>
    </app-dialog>
  `,
})
class DialogHost {
  visible = signal(false);
  closable = signal(true);
  unsaved = signal(false);
  error = signal('');
  closed = 0;
}

describe('Spartan dialog integration', () => {
  it('opens an accessible dialog and synchronizes a user close with its owner', async () => {
    const fixture = TestBed.createComponent(DialogHost);
    fixture.detectChanges();
    await fixture.whenStable();
    const trigger = fixture.nativeElement.querySelector(
      '#open-dialog',
    ) as HTMLButtonElement;
    trigger.focus();
    trigger.click();
    await fixture.whenStable();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain('Edit settings');
    expect(dialog.querySelector('#dialog-name')).toBeTruthy();
    (
      dialog.querySelector('[data-slot="dialog-close"]') as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve, 150));
    await fixture.whenStable();
    expect(fixture.componentInstance.visible()).toBeFalse();
    expect(fixture.componentInstance.closed).toBe(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
  it('removes dismissal controls while an action is pending', async () => {
    const fixture = TestBed.createComponent(DialogHost);
    fixture.componentInstance.closable.set(false);
    fixture.componentInstance.visible.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.querySelector('[data-slot="dialog-close"]')).toBeNull();
    fixture.componentInstance.visible.set(false);
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve, 150));
    await fixture.whenStable();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  async function open(setUp?: (host: DialogHost) => void) {
    const fixture = TestBed.createComponent(DialogHost);
    const host = fixture.componentInstance;
    host.visible.set(true);
    setUp?.(host);
    fixture.autoDetectChanges();
    await until(() => titles().length === 1);
    return { fixture, host };
  }
  const titles = () => Array.from(document.querySelectorAll('[role="dialog"] h2'), title => title.textContent!.trim());
  const click = (label: string) =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
      .find(button => button.textContent!.trim() === label)!.click();
  const until = async (condition: () => boolean) => {
    for (let i = 0; i < 100 && !condition(); i++) await new Promise(resolve => setTimeout(resolve, 10));
    expect(condition()).toBeTrue();
  };
  const escape = () => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));

  it('asks before Escape or the close button drops unsaved input, and keeps the field in place', async () => {
    const { host } = await open(({ unsaved }) => unsaved.set(true));
    const field = document.querySelector<HTMLInputElement>('#dialog-name')!;
    field.value = 'Half filled';
    field.focus();
    escape();
    await until(() => titles().length === 2);
    expect(titles()).toEqual(['Edit settings', 'Discard your changes?']);
    click('Keep editing');
    await until(() => titles().length === 1);
    expect(host.visible()).toBeTrue();
    expect(document.querySelector('#dialog-name')).toBe(field);
    expect(document.activeElement).toBe(field);

    document.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!.click();
    await until(() => titles().length === 2);
    click('Discard');
    await until(() => titles().length === 0);
    expect(host.visible()).toBeFalse();
    expect(host.closed).toBe(1);
  });

  it('does not ask when its owner closes it, for example after a save', async () => {
    const { host } = await open(({ unsaved }) => unsaved.set(true));
    click('Done');
    await until(() => titles().length === 0);
    expect(host.closed).toBe(1);
  });

  it('shows why a save failed', async () => {
    const { host, fixture } = await open();
    expect(document.querySelector('.app-dialog-error')).toBeNull();
    host.error.set('The name is taken.');
    await fixture.whenStable();
    expect(document.querySelector('.app-dialog-error[role="alert"]')?.textContent).toBe('The name is taken.');
  });

  it('moves the focus to the page when the button that opened it is gone', async () => {
    const main = document.body.appendChild(document.createElement('main'));
    main.id = 'main-content';
    main.tabIndex = -1;
    try {
      const fixture = TestBed.createComponent(DialogHost);
      fixture.autoDetectChanges();
      await fixture.whenStable();
      const opener = fixture.nativeElement.querySelector('#open-dialog') as HTMLButtonElement;
      opener.focus();
      opener.click();
      await until(() => titles().length === 1);
      opener.remove();
      escape();
      await until(() => document.activeElement === main);
    } finally {
      main.remove();
    }
  });

  describe('and the Back button of the browser', () => {
    @Component({ template: '' })
    class Page {}

    let location: Location;
    let router: Router;

    beforeEach(async () => {
      TestBed.configureTestingModule({
        // As in the app config.
        providers: [
          { provide: DEFAULT_DIALOG_CONFIG, useValue: { ...new DialogConfig(), closeOnNavigation: false } },
          provideRouter(
            [{ path: 'one', component: Page }, { path: 'two', component: Page }],
            withRouterConfig({ canceledNavigationResolution: 'computed' }),
          ),
        ],
      });
      location = TestBed.inject(Location);
      router = TestBed.inject(Router);
      router.initialNavigation();
      await router.navigateByUrl('/one');
      await router.navigateByUrl('/two');
    });

    it('closes the dialog and stays on the page, then leaves the page', async () => {
      const { host } = await open();
      location.back();
      await until(() => titles().length === 0);
      expect(host.visible()).toBeFalse();
      await until(() => location.path() === '/two');
      expect(router.url).toBe('/two');
      location.back();
      await until(() => router.url === '/one');
    });

    it('asks about unsaved input first, and closes only that question when pressed again', async () => {
      const { host } = await open(({ unsaved }) => unsaved.set(true));
      location.back();
      await until(() => titles().length === 2 && location.path() === '/two');
      location.back();
      await until(() => titles().length === 1 && location.path() === '/two');
      expect(host.visible()).toBeTrue();
      expect(router.url).toBe('/two');
    });

    it('waits for a running action', async () => {
      const { host } = await open(({ closable }) => closable.set(false));
      location.back();
      await new Promise(resolve => setTimeout(resolve, 50));
      expect(host.visible()).toBeTrue();
      expect([router.url, location.path()]).toEqual(['/two', '/two']);
    });
  });
});
