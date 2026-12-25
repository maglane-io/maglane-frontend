import {HttpClient} from '@angular/common/http';
import {Subject} from 'rxjs';
import {AlertsPage} from '../models/Alert';
import {AlertsService} from './alerts.service';

describe('AlertsService', () => {
  it('coalesces concurrent load requests and issues a fresh request after completion', () => {
    const firstResponse = new Subject<AlertsPage>();
    const secondResponse = new Subject<AlertsPage>();
    const http = jasmine.createSpyObj<HttpClient>('HttpClient', ['get']);
    http.get.and.returnValues(firstResponse, secondResponse);

    const service = new AlertsService(http);
    const seenA: AlertsPage[] = [];
    const seenB: AlertsPage[] = [];

    service.load().subscribe(page => seenA.push(page));
    service.load().subscribe(page => seenB.push(page));

    expect(http.get).toHaveBeenCalledTimes(1);

    const page1 = {rules: [], destinations: [], incidents: [], deliveries: [], next_cursor: 0};
    firstResponse.next(page1);
    firstResponse.complete();

    expect(seenA).toEqual([page1]);
    expect(seenB).toEqual([page1]);

    service.load().subscribe();
    expect(http.get).toHaveBeenCalledTimes(2);
  });
});
