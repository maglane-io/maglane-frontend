import {Injectable} from '@angular/core';
import {toast} from '@spartan-ng/brain/sonner';

@Injectable({providedIn: 'root'})
export class NotificationService {
  showError(message: string): void { toast.error(message, {duration: 6000}); }
  showSuccess(message: string): void { toast.success(message, {duration: 4000}); }
  showInfo(message: string): void { toast.info(message, {duration: 4000}); }
  showWarn(message: string): void { toast.warning(message, {duration: 5000}); }
}
