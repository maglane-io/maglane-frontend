import {Injectable} from '@angular/core';
import {UserService} from './user.service';
import {ActivatedRouteSnapshot, CanActivate, CanActivateChild, Router, RouterStateSnapshot, UrlTree} from '@angular/router';
import {getAuthToken} from './auth-token-storage';

@Injectable({
  providedIn: 'root'
})
export class AuthGuardService implements CanActivate, CanActivateChild {
  constructor(private router: Router) { }

  canActivate(route: ActivatedRouteSnapshot, state: RouterStateSnapshot): boolean | UrlTree | Promise<boolean | UrlTree> {
    const returnUrl = state.url || '';
    const requiresAdmin = route.data['requiresAdmin'] === true;
    const hasToken = !!getAuthToken();

    if (UserService.authState() === 'checking') {
      this.storeReturnUrl(returnUrl);
      return this.waitForAuthResolution(returnUrl, requiresAdmin);
    }

    if (!UserService.isLoggedIn()) {
      if (hasToken) {
        UserService.setChecking();
        this.storeReturnUrl(returnUrl);
        return this.waitForAuthResolution(returnUrl, requiresAdmin);
      }

      this.storeReturnUrl(returnUrl);
      return this.router.createUrlTree(['login'], {
        queryParams: returnUrl ? { returnUrl } : undefined,
      });
    }

    return this.authorizeAuthenticatedUser(requiresAdmin);
  }

  canActivateChild(route: ActivatedRouteSnapshot, state: RouterStateSnapshot): boolean | UrlTree | Promise<boolean | UrlTree> {
    return this.canActivate(route, state);
  }

  private storeReturnUrl(returnUrl: string): void {
    if (typeof window !== 'undefined' && returnUrl) {
      window.sessionStorage.setItem('maglane-return-url', returnUrl);
    }
  }

  private waitForAuthResolution(returnUrl: string, requiresAdmin: boolean): Promise<boolean | UrlTree> {
    return UserService.whenAuthResolved(10000).then(state => {
      if (state === 'authenticated') {
        return this.authorizeAuthenticatedUser(requiresAdmin);
      }
      return this.router.createUrlTree(['login'], {
        queryParams: returnUrl ? { returnUrl } : undefined,
      });
    });
  }

  private authorizeAuthenticatedUser(requiresAdmin: boolean): boolean | UrlTree {
    if (requiresAdmin && !UserService.isAdmin()) {
      return this.router.createUrlTree(['/']);
    }

    return true;
  }
}
