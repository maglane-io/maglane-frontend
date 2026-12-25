import {Injectable, signal} from '@angular/core';
import {HttpService} from '../http.service';
import {Router} from '@angular/router';
import {NotificationService} from '../notification-service.service';
import {AuthInterceptor} from '../auth-interceptor.interceptor';
import {clearBootstrapPrefetch} from '../bootstrap-prefetch.interceptor';
import {BehaviorSubject} from 'rxjs';
import {WorkspaceService} from '../workspace.service';
import {clearAuthToken, getAuthToken} from './auth-token-storage';

export type AuthState = 'checking' | 'authenticated' | 'unauthenticated';

@Injectable({
  providedIn: 'root'
})
export class UserService {
  private static readonly _authState = signal<AuthState>('checking');
  private static readonly _authStateSubject = new BehaviorSubject<AuthState>('checking');
  public static readonly authState$ = UserService._authStateSubject.asObservable();
  private static role = 'user';
  private static roleSubject = new BehaviorSubject<string | undefined>(undefined);
  readonly email = signal('');
  public readonly role$ = UserService.roleSubject.asObservable();

  constructor(
    private http: HttpService,
    private router: Router,
    private notification: NotificationService,
    private workspaces: WorkspaceService,
  ) {
    this.initializeSession();
  }

  private initializeSession() {
    if (typeof window === 'undefined') {
      UserService.setAuthState('unauthenticated');
      return;
    }

    const token = getAuthToken();
    if (token) {
      UserService.setAuthState('checking');
      this.getAndSetRole();
      return;
    }

    UserService.setAuthState('unauthenticated');
  }

  public getAndSetRole() {
    if (UserService.authState() !== 'authenticated') {
      UserService.setAuthState('checking');
    }
    const sessionToken = getAuthToken();
    this.http.getUserProfile().subscribe({
      next: res => {
        if (getAuthToken() !== sessionToken) return;
        this.email.set(res.email);
        UserService.setAuthState('authenticated');
        UserService.setRole(res.role);
      },
      error: err => {
        if (getAuthToken() !== sessionToken) return;
        this.email.set('');
        if (err.status && err.status !== 401 && err.status !== 403) {
          this.notification.showError("Error while loading account! " + err.error.message)
        }
        if (err.status === 401 || err.status === 403) {
          this.logoutAndRedirect();
          return;
        }
        if (!err.status || err.status === 0) {
          // If the backend cannot be reached we keep the token but fall back to the login view.
          UserService.setAuthState('unauthenticated');
          UserService.setRole('user');
          return;
        }
        UserService.setAuthState('unauthenticated');
        UserService.setRole('user');
      }
    })
  }

  public static isLoggedIn() {
    return UserService._authState() === 'authenticated';
  }

  public static setLoggedIn(loggedIn: boolean) {
    UserService.setAuthState(loggedIn ? 'authenticated' : 'unauthenticated');
  }

  public static setChecking() {
    UserService.setAuthState('checking');
  }

  public static setRole(role: string) {
    UserService.role = role;
    UserService.roleSubject.next(role);
  }

  public static isAdmin() {
    return UserService.role === 'admin';
  }

  public logout() {
    this.email.set('');
    clearAuthToken();
    clearBootstrapPrefetch();
    AuthInterceptor.setToken('');
    this.workspaces.reset();
    UserService.setLoggedIn(false);
    UserService.setRole('user');
  }

  public logoutAndRedirect() {
    this.logout()
    this.router.navigate(['/login']);
  }

  public static authState() {
    return UserService._authState();
  }

  public static whenAuthResolved(timeoutMs = 10000): Promise<AuthState> {
    const current = UserService._authState();
    if (current !== 'checking') {
      return Promise.resolve(current);
    }

    return new Promise(resolve => {
      let settled = false;
      const finish = (state: AuthState) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        sub.unsubscribe();
        resolve(state);
      };
      const timer = setTimeout(() => finish(UserService._authState()), timeoutMs);
      const sub = UserService._authStateSubject.subscribe(state => {
        if (state !== 'checking') {
          finish(state);
        }
      });
    });
  }

  private static setAuthState(state: AuthState) {
    UserService._authState.set(state);
    if (UserService._authStateSubject.value !== state) {
      UserService._authStateSubject.next(state);
    }
  }

}
