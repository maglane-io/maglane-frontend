import {TestBed} from '@angular/core/testing';
import {NotificationService, ToastDispatcher} from './notification-service.service';

describe('NotificationService', () => {
  let service: NotificationService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(NotificationService);
  });

  it('queues notifications until the deferred toaster attaches, then flushes in order', () => {
    expect(service.toasterNeeded()).toBeFalse();

    service.showSuccess('Saved');
    service.showError('Failed');
    expect(service.toasterNeeded()).toBeTrue();

    const dispatcher = jasmine.createSpyObj<ToastDispatcher>('ToastDispatcher', [
      'error',
      'success',
      'info',
      'warning',
    ]);
    const detach = service.attachToaster(dispatcher);
    expect(dispatcher.success).not.toHaveBeenCalled();

    service.flushPending();
    expect(dispatcher.success).toHaveBeenCalledOnceWith('Saved', {duration: 4000});
    expect(dispatcher.error).toHaveBeenCalledOnceWith('Failed', {duration: 6000});

    service.showInfo('Heads up');
    expect(dispatcher.info).toHaveBeenCalledOnceWith('Heads up', {duration: 4000});

    detach();
    service.showWarn('Queued again');
    expect(dispatcher.warning).not.toHaveBeenCalled();
  });
});
