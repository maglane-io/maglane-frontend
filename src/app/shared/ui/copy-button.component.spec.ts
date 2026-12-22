import {TestBed} from '@angular/core/testing';
import {ClipboardService} from '../../services/clipboard.service';
import {NotificationService} from '../../services/notification-service.service';
import {CopyButtonComponent} from './copy-button.component';

describe('CopyButtonComponent', () => {
  async function click(copied: boolean) {
    const clipboard = jasmine.createSpyObj<ClipboardService>('ClipboardService', ['copyText']);
    clipboard.copyText.and.resolveTo(copied);
    const notification = jasmine.createSpyObj<NotificationService>('NotificationService', ['showWarn']);
    TestBed.configureTestingModule({providers: [
      {provide: ClipboardService, useValue: clipboard}, {provide: NotificationService, useValue: notification},
    ]});
    const fixture = TestBed.createComponent(CopyButtonComponent);
    fixture.componentRef.setInput('value', '192.0.2.1:8080');
    fixture.componentRef.setInput('label', 'address');
    fixture.detectChanges();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    expect(button.getAttribute('aria-label')).toBe('Copy address');
    button.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(clipboard.copyText).toHaveBeenCalledOnceWith('192.0.2.1:8080');
    return {fixture, notification};
  }

  it('confirms a copied value', async () => {
    const {fixture, notification} = await click(true);
    expect(fixture.nativeElement.querySelector('.icon-check')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toBe('Copied');
    expect(notification.showWarn).not.toHaveBeenCalled();
  });

  it('says when nothing was copied', async () => {
    const {fixture, notification} = await click(false);
    expect(fixture.nativeElement.querySelector('.icon-check')).toBeNull();
    expect(notification.showWarn).toHaveBeenCalled();
  });
});
