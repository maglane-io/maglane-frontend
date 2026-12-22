import {HlmButton} from '@spartan-ng/helm/button';
import {DialogComponent} from '../shared/ui/dialog.component';
import {PasswordComponent} from '../shared/ui/password.component';
import { Component, computed, inject, Signal, signal } from '@angular/core';
import { FormBuilder, FormGroup, Validators, AbstractControl, ValidationErrors } from '@angular/forms';

import { ReactiveFormsModule } from '@angular/forms';
import {HttpService} from '../services/http.service';
import {ChangePassword} from '../models/ChangePassword';
import {NotificationService} from '../services/notification-service.service';
import {getHttpErrorMessage} from '../shared/http-error';

import {ThemeService, ThemeName} from '../services/theme.service';
import {WorkspaceService} from '../services/workspace.service';

import {DeleteAccount} from '../models/DeleteAccount';
import {UserService} from '../services/authorization/user.service';

import { passwordMinLength, passwordPolicyMessages, passwordPolicyValidators } from '../auth/password-policy';

@Component({
    selector: 'app-account',
  imports: [HlmButton, DialogComponent, PasswordComponent, ReactiveFormsModule],
    templateUrl: './account.component.html',
    styleUrls: ['./account.component.scss']
})
export class AccountComponent {
  passwordForm: FormGroup;
  deleteAccountForm: FormGroup;
  readonly email: Signal<string>;
  readonly passwordDialogVisible = signal(false);
  readonly changingPassword = signal(false);
  /** Why the last try failed. */
  readonly passwordError = signal('');
  readonly deleteDialogVisible = signal(false);
  readonly deletingAccount = signal(false);
  readonly deleteError = signal('');
  readonly themes: ThemeName[];
  readonly currentTheme: Signal<ThemeName>;
  private readonly purpleActivationTarget = 10;
  private purpleActivationCount = 0;
  private readonly themeLabels: Record<ThemeName, string> = {
    green: 'Green',
    blue: 'Blue',
    red: 'Red',
    purple: 'Purple'
  };

  private readonly themeColors: Record<ThemeName, string> = {
    green: '#348566',
    blue: '#3b82f6',
    red: '#dc2626',
    purple: '#8b5cf6'
  };
  readonly passwordRequirements = passwordPolicyMessages();
  private readonly workspaces = inject(WorkspaceService);
  /** Workspaces that are not deleted with the account, so somebody else has to own them too. */
  readonly otherOwnedWorkspaces = computed(() => this.workspaces.workspaces()
    .filter(workspace => workspace.role === 'owner' && !workspace.personal)
    .map(workspace => workspace.name)
    .join(', '));

  constructor(private fb: FormBuilder,
              private http: HttpService,
              private themeService: ThemeService,
              private userService: UserService,
              private notification: NotificationService) {
    this.passwordForm = this.fb.group(
      {
        oldPassword: ['', [Validators.required]],
        newPassword: ['', passwordPolicyValidators()],
        newPasswordCheck: ['', [Validators.required]],
      },
      { validators: this.passwordsMatchValidator }
    );

    this.deleteAccountForm = this.fb.group({
      password: ['', [Validators.required]],
    });

    this.themes = this.themeService.themes;
    this.currentTheme = this.themeService.theme;
    this.email = this.userService.email;
  }

  setTheme(theme: ThemeName): void {
    this.themeService.setTheme(theme);
    if (theme === 'purple') {
      this.handlePurpleSecret();
      return;
    }
    this.resetPurpleActivation();
  }

  labelFor(theme: ThemeName): string {
    return this.themeLabels[theme];
  }

  colorFor(theme: ThemeName): string {
    return this.themeColors[theme];
  }

  passwordRequirementMet(index: number): boolean {
    const password = String(this.passwordForm.get('newPassword')?.value ?? '');
    if (!password) {
      return false;
    }

    switch (index) {
      case 0:
        return password.length >= passwordMinLength;
      case 1:
        return /[A-Z]/.test(password);
      case 2:
        return /[a-z]/.test(password);
      case 3:
        return /\d/.test(password);
      case 4:
        return !/\s/.test(password);
      default:
        return false;
    }
  }

  passwordsMatchValidator(group: AbstractControl): ValidationErrors | null {
    const newPass = group.get('newPassword')?.value;
    const newPassCheck = group.get('newPasswordCheck')?.value;
    return newPass && newPassCheck && newPass === newPassCheck
      ? null
      : { passwordsMismatch: true };
  }

  onSubmit(): void {
    if (this.passwordForm.invalid) {
      this.passwordForm.markAllAsTouched();
      return;
    }
    if (this.changingPassword()) {
      return;
    }

    const changePass: ChangePassword = this.passwordForm.value;
    this.changingPassword.set(true);
    this.passwordError.set('');
    this.http.changePassword(changePass).subscribe({
      next: () => {
        // The backend has ended every session, including this one.
        this.notification.showSuccess('Password changed. Sign in again.');
        this.userService.logoutAndRedirect();
      },
      error: err => {
        this.changingPassword.set(false);
        const message = getHttpErrorMessage(err);
        if (/invalid old password/i.test(message)) {
          const field = this.passwordForm.get('oldPassword')!;
          field.setErrors({wrong: true});
          field.markAsTouched();
          document.getElementById('oldPassword')?.focus();
        } else {
          this.passwordError.set(message);
        }
      }
    });
  }

  /** Forgets the typed passwords once the dialog is gone. */
  onPasswordDialogHide(): void {
    this.passwordError.set('');
    this.passwordForm.reset({oldPassword: '', newPassword: '', newPasswordCheck: ''});
  }

  onDeleteAccount(): void {
    if (this.deleteAccountForm.invalid) {
      this.deleteAccountForm.markAllAsTouched();
      return;
    }
    if (this.deletingAccount()) {
      return;
    }

    const payload: DeleteAccount = this.deleteAccountForm.value;
    this.deletingAccount.set(true);
    this.deleteError.set('');
    this.http.deleteAccount(payload).subscribe({
      next: res => {
        this.notification.showSuccess(res);
        this.userService.logoutAndRedirect();
      },
      error: err => {
        this.deletingAccount.set(false);
        this.deleteError.set(err.status === 409
          ? 'You are still the only owner of a workspace. Make someone else an owner under Members first.'
          : getHttpErrorMessage(err));
      }
    });
  }

  onDeleteDialogHide(): void {
    this.deleteDialogVisible.set(false);
    this.deletingAccount.set(false);
    this.deleteError.set('');
    this.deleteAccountForm.reset({ password: '' });
  }

  private handlePurpleSecret(): void {
    this.purpleActivationCount += 1;
    const remaining = this.purpleActivationTarget - this.purpleActivationCount;

    if (remaining > 0 && remaining <= 3) {
      this.notification.showInfo(`${remaining}...`);
    }

    if (remaining <= 0) {
      this.resetPurpleActivation();
      this.redirectToGithub();
    }
  }

  private resetPurpleActivation(): void {
    this.purpleActivationCount = 0;
  }

  private redirectToGithub(): void {
    if (typeof globalThis !== 'undefined' && globalThis.location) {
      globalThis.location.href = 'https://github.com/Kuucheen';
    }
  }
}
