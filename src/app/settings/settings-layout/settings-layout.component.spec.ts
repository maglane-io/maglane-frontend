import {Component, signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {OverlayContainer} from '@angular/cdk/overlay';
import {provideRouter, Router} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {By} from '@angular/platform-browser';
import {BehaviorSubject} from 'rxjs';
import {UserService} from '../../services/authorization/user.service';
import {SettingsLayoutComponent} from './settings-layout.component';
import {unsavedChangesGuard} from '../unsaved-changes/unsaved-changes.guard';
import {UnsavedChangesService} from '../unsaved-changes/unsaved-changes.service';

const dirty = signal(false);
const saving = signal(false);

@Component({template: 'editor'})
class EditorComponent {
  readonly saving = saving;
  hasUnsavedChanges(): boolean { return dirty(); }
}

@Component({template: 'other'})
class OtherComponent {}

describe('SettingsLayoutComponent', () => {
  let harness: RouterTestingHarness;
  let router: Router;
  let role: BehaviorSubject<string>;

  const layout = () => harness.routeNativeElement!.closest('app-settings-layout') ?? harness.routeNativeElement!;
  const text = (selector: string) => Array.from(layout().querySelectorAll(selector), element => element.textContent!.trim());

  /** The navigation is still pending while the dialog is open, so whenStable() would wait forever. */
  async function answer(label: string): Promise<void> {
    const overlay = TestBed.inject(OverlayContainer).getContainerElement();
    let button: HTMLButtonElement | undefined;
    while (!button) {
      await new Promise(resolve => setTimeout(resolve));
      button = Array.from(overlay.querySelectorAll('button')).find(element => element.textContent!.includes(label));
    }
    button.click();
  }

  beforeEach(async () => {
    dirty.set(false);
    saving.set(false);
    role = new BehaviorSubject('admin');
    UserService.setLoggedIn(true);
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: '', component: SettingsLayoutComponent, children: [
              {path: 'checker/settings', component: EditorComponent, canDeactivate: [unsavedChangesGuard]},
              {path: 'account', component: OtherComponent},
            ],
          },
          {path: 'login', component: OtherComponent},
        ]),
        {provide: UserService, useValue: {role$: role}},
      ],
    }).compileComponents();
    harness = await RouterTestingHarness.create('/checker/settings');
    router = TestBed.inject(Router);
  });

  afterEach(() => UserService.setLoggedIn(false));

  it('groups the pages by who they affect and marks the open one', async () => {
    expect(text('.settings-nav h2')).toEqual(['Workspace', 'You', 'Admin']);
    expect(text('.settings-nav [aria-current="page"]')).toEqual(['Checker']);
    expect(layout().querySelector<HTMLSelectElement>('select')!.value).toBe('/checker/settings');

    role.next('user');
    await harness.fixture.whenStable();
    expect(text('.settings-nav h2')).toEqual(['Workspace', 'You']);
  });

  it('leaves right away when nothing was changed', async () => {
    await router.navigateByUrl('/account');
    expect(router.url).toBe('/account');
  });

  it('asks before leaving with unsaved changes', async () => {
    dirty.set(true);
    let leaving = router.navigateByUrl('/account');
    await answer('Keep editing');
    expect(await leaving).toBeFalse();
    expect(router.url).toBe('/checker/settings');

    leaving = router.navigateByUrl('/account');
    await answer('Discard changes');
    expect(await leaving).toBeTrue();
    expect(router.url).toBe('/account');
  });

  it('keeps the page and closes the question on a second attempt to leave, then asks again', async () => {
    dirty.set(true);
    const {asking} = TestBed.inject(UnsavedChangesService);
    const first = router.navigateByUrl('/account');
    while (!asking()) await new Promise(resolve => setTimeout(resolve));
    expect(await router.navigateByUrl('/login')).toBeFalse();
    expect(await first).toBeFalse();
    expect(asking()).toBeFalse();
    expect(router.url).toBe('/checker/settings');

    const leaving = router.navigateByUrl('/account');
    await answer('Discard changes');
    expect(await leaving).toBeTrue();
  });

  it('waits for a running save and asks only if it leaves something unsaved', async () => {
    const {asking} = TestBed.inject(UnsavedChangesService);
    dirty.set(true);
    saving.set(true);
    let leaving = router.navigateByUrl('/account');
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(asking()).toBeFalse();
    expect(router.url).toBe('/checker/settings');
    // The save failed, so the edits are still there.
    saving.set(false);
    await answer('Keep editing');
    expect(await leaving).toBeFalse();

    saving.set(true);
    leaving = router.navigateByUrl('/account');
    dirty.set(false);
    saving.set(false);
    expect(await leaving).toBeTrue();
  });

  it('puts the phone navigation back when the user keeps editing', async () => {
    dirty.set(true);
    const select = layout().querySelector<HTMLSelectElement>('select')!;
    select.value = '/account';
    select.dispatchEvent(new Event('change'));
    await answer('Keep editing');
    await harness.fixture.whenStable();
    expect(select.value).toBe('/checker/settings');
  });

  it('never holds back the way to the login page after signing out', async () => {
    dirty.set(true);
    UserService.setLoggedIn(false);
    expect(await router.navigateByUrl('/login')).toBeTrue();
  });

  it('warns before a reload unless the user already agreed to discard', async () => {
    // A real beforeunload event makes Karma stop the run, so call the listener.
    const component = harness.fixture.debugElement.query(By.directive(SettingsLayoutComponent)).componentInstance;
    const reload = () => {
      const event = new Event('beforeunload', {cancelable: true});
      component['warnBeforeUnload'](event);
      return !event.defaultPrevented;
    };
    expect(reload()).toBeTrue();
    dirty.set(true);
    expect(reload()).toBeFalse();

    const leaving = TestBed.inject(UnsavedChangesService).confirmLeave({reloads: true});
    await answer('Discard changes');
    expect(await leaving).toBeTrue();
    expect(reload()).toBeTrue();
  });
});
