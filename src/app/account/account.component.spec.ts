import {ApplicationRef} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {of, Subject, throwError} from 'rxjs';

import {Workspace} from '../models/Workspace';
import {UserService} from '../services/authorization/user.service';
import {HttpService} from '../services/http.service';
import {NotificationService} from '../services/notification-service.service';
import {ThemeName, ThemeService} from '../services/theme.service';
import {WorkspaceService} from '../services/workspace.service';
import {AccountComponent} from './account.component';

describe('AccountComponent', () => {
  let component: AccountComponent;
  let fixture: ComponentFixture<AccountComponent>;
  let http: jasmine.SpyObj<HttpService>;
  let notification: jasmine.SpyObj<NotificationService>;
  let logout: jasmine.Spy;
  let theme: ThemeName;

  const passwords = {
    oldPassword: 'CurrentPassword1',
    newPassword: 'Replacement1',
    newPasswordCheck: 'Replacement1',
  };

  beforeEach(async () => {
    http = jasmine.createSpyObj<HttpService>('HttpService', ['changePassword', 'deleteAccount']);
    notification = jasmine.createSpyObj<NotificationService>('NotificationService', ['showInfo', 'showSuccess']);
    await TestBed.configureTestingModule({
      imports: [AccountComponent],
      providers: [
        {provide: HttpService, useValue: http},
        {provide: NotificationService, useValue: notification},
      ],
    })
    .compileComponents();

    const user = TestBed.inject(UserService);
    user.email.set('person@example.test');
    logout = spyOn(user, 'logoutAndRedirect');
    theme = TestBed.inject(ThemeService).theme();
    fixture = TestBed.createComponent(AccountComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    TestBed.inject(ThemeService).setTheme(theme);
    TestBed.inject(UserService).email.set('');
    TestBed.inject(ApplicationRef).tick();
    // Dialogs render in the CDK overlay outside the fixture.
    document.querySelectorAll('.cdk-overlay-container').forEach(container => container.replaceChildren());
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('lists the account settings as rows and keeps deletion in a danger card at the end', () => {
    const cards = Array.from(page().querySelectorAll('.settings-card'));
    const titles = (card: Element) => Array.from(card.querySelectorAll('h3')).map(title => title.textContent);
    expect(cards.map(titles)).toEqual([['Email', 'Password', 'Accent color'], ['Delete account']]);
    expect(cards.map(card => card.classList.contains('settings-card--danger'))).toEqual([false, true]);
    expect(cards[0].textContent).toContain('person@example.test');
    // Forms open in a dialog, so the page itself has no fields.
    expect(page().querySelector('input')).toBeNull();
  });

  it('applies an accent color at once', async () => {
    const swatch = (name: string) => Array.from(page().querySelectorAll<HTMLButtonElement>('.theme-swatch'))
      .find(button => button.textContent?.includes(name))!;
    swatch('Blue').click();
    await settle();
    expect(TestBed.inject(ThemeService).theme()).toBe('blue');
    expect(document.documentElement.classList).toContain('theme-blue');
    expect(swatch('Blue').getAttribute('aria-pressed')).toBe('true');
    expect(swatch('Green').getAttribute('aria-pressed')).toBe('false');
  });

  it('opens the password form from its row and forgets the passwords when it closes', async () => {
    expect(passwordForm()).toBeNull();
    await openPasswordForm();
    expect(passwordForm()).not.toBeNull();
    component.passwordForm.setValue(passwords);

    dialogButton('Cancel').click();
    await closed(passwordForm);
    expect(component.passwordForm.value).toEqual({oldPassword: '', newPassword: '', newPasswordCheck: ''});
    expect(component.passwordForm.touched).toBeFalse();
    expect(http.changePassword).not.toHaveBeenCalled();
  });

  it('shows the password requirements only while a new password is typed', async () => {
    await openPasswordForm();
    const requirements = () => Array.from(document.querySelectorAll('.requirements li'));
    expect(requirements().length).toBe(0);

    await type('#newPassword', 'short');
    expect(requirements().length).toBe(component.passwordRequirements.length);
    expect(requirements().filter(item => item.classList.contains('is-met')).length).toBeLessThan(component.passwordRequirements.length);
    await type('#newPassword', passwords.newPassword);
    expect(requirements().every(item => item.classList.contains('is-met'))).toBeTrue();
    await type('#newPassword', '');
    expect(requirements().length).toBe(0);
  });

  it('tracks the password policy as the user types', () => {
    component.passwordForm.setValue(passwords);

    expect(component.passwordRequirements.every((_, index) => component.passwordRequirementMet(index))).toBeTrue();
    expect(component.passwordForm.valid).toBeTrue();
  });

  it('does not send a password that misses a requirement or does not match', async () => {
    await openPasswordForm();
    for (const invalid of [
      {...passwords, oldPassword: ''},
      {...passwords, newPassword: 'weak', newPasswordCheck: 'weak'},
      {...passwords, newPasswordCheck: 'Replacement2'},
    ]) {
      component.passwordForm.setValue(invalid);
      passwordForm()!.requestSubmit();
    }
    await settle();
    expect(http.changePassword).not.toHaveBeenCalled();
    expect(passwordForm()?.textContent).toContain('Passwords do not match.');
  });

  it('sends the three password fields once and signs out, because the change ends every session', async () => {
    const reply = new Subject<string>();
    http.changePassword.and.returnValue(reply);
    await openPasswordForm();
    expect(passwordForm()!.textContent).toContain('sign in again on all devices');
    component.passwordForm.setValue(passwords);
    passwordForm()!.requestSubmit();
    passwordForm()!.requestSubmit();
    expect(http.changePassword).toHaveBeenCalledOnceWith(passwords);
    await settle();
    expect(logout).not.toHaveBeenCalled();

    reply.next('Password changed successfully');
    reply.complete();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(notification.showSuccess).toHaveBeenCalledOnceWith('Password changed. Sign in again.');
  });

  it('stays signed in and says why in the form when the change fails', async () => {
    http.changePassword.and.returnValue(throwError(() => ({status: 401, error: {error: 'Invalid old password'}})));
    await openPasswordForm();
    component.passwordForm.setValue(passwords);
    passwordForm()!.requestSubmit();
    await settle();
    expect(passwordForm()!.querySelector('[role="alert"]')?.textContent).toBe('This is not your current password.');
    expect(document.activeElement?.id).toBe('oldPassword');
    expect(logout).not.toHaveBeenCalled();
    expect(component.passwordForm.value).toEqual(passwords);
    expect(component.changingPassword()).toBeFalse();

    dialogButton('Cancel').click();
    await closed(passwordForm);
    await openPasswordForm();
    expect(passwordForm()!.querySelector('[role="alert"]')).toBeNull();
  });

  it('deletes the account only after the password is entered, then signs out', async () => {
    http.deleteAccount.and.returnValue(of('Account deleted'));
    (page().querySelector('.delete-account') as HTMLButtonElement).click();
    await settle();
    const form = document.querySelector('#delete-account-form') as HTMLFormElement;
    expect(form.textContent).toContain('person@example.test');
    form.requestSubmit();
    await settle();
    expect(http.deleteAccount).not.toHaveBeenCalled();
    expect(form.textContent).toContain('Enter your password.');

    await type('#deletePassword', 'CurrentPassword1');
    form.requestSubmit();
    expect(http.deleteAccount).toHaveBeenCalledOnceWith({password: 'CurrentPassword1'});
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('names the workspaces that need another owner, and says so again when deletion is refused', async () => {
    const workspaces = TestBed.inject(WorkspaceService).workspaces;
    const owned = (name: string, extra: Partial<Workspace> = {}) => ({name, role: 'owner', personal: false, ...extra}) as Workspace;
    workspaces.set([owned('Mine', {personal: true}), owned('Theirs', {role: 'admin'})]);
    component.deleteDialogVisible.set(true);
    await settle();
    const form = document.querySelector('#delete-account-form') as HTMLFormElement;
    expect(form.textContent).toContain('your personal workspace');
    expect(form.textContent).not.toContain('second owner');

    workspaces.set([owned('Mine', {personal: true}), owned('Research'), owned('Theirs', {role: 'admin'}), owned('Ops')]);
    await settle();
    expect(form.textContent).toContain('Research, Ops must have a second owner first.');

    http.deleteAccount.and.returnValue(throwError(() => ({status: 409, error: {error: 'Transfer ownership'}})));
    await type('#deletePassword', 'CurrentPassword1');
    form.requestSubmit();
    await settle();
    expect(form.querySelector('[role="alert"]')?.textContent).toContain('Make someone else an owner under Members first.');
    expect(logout).not.toHaveBeenCalled();
    expect(component.deletingAccount()).toBeFalse();
  });

  it('clears destructive confirmation state when the dialog closes', () => {
    component.deleteDialogVisible.set(true);
    component.deletingAccount.set(true);
    component.deleteError.set('Invalid password');
    component.deleteAccountForm.setValue({password: 'CurrentPassword1'});

    component.onDeleteDialogHide();

    expect(component.deleteDialogVisible()).toBeFalse();
    expect(component.deletingAccount()).toBeFalse();
    expect(component.deleteError()).toBe('');
    expect(component.deleteAccountForm.get('password')?.value).toBe('');
  });

  function page(): HTMLElement {
    return fixture.nativeElement;
  }

  function passwordForm(): HTMLFormElement | null {
    return document.querySelector('#change-password-form');
  }

  async function openPasswordForm(): Promise<void> {
    (page().querySelector('.change-password') as HTMLButtonElement).click();
    await settle();
  }

  function dialogButton(name: string): HTMLButtonElement {
    return Array.from(document.querySelectorAll<HTMLButtonElement>('.app-dialog-footer button'))
      .find(button => button.textContent!.trim() === name)!;
  }

  async function type(selector: string, value: string): Promise<void> {
    const input = document.querySelector(selector) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  /** Waits for the closing animation, after which the dialog content is gone. */
  async function closed(content: () => HTMLElement | null): Promise<void> {
    for (let attempt = 0; attempt < 50 && content(); attempt++) {
      await settle();
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    expect(content()).toBeNull();
  }

  /** Runs change detection for the fixture and the overlay views attached to the application. */
  async function settle(): Promise<void> {
    TestBed.inject(ApplicationRef).tick();
    await fixture.whenStable();
  }
});
