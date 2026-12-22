import {provideZonelessChangeDetection} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {BehaviorSubject, of, throwError} from 'rxjs';
import {AdminBlacklistComponent} from './admin-blacklist.component';
import {GlobalSettings} from '../../models/GlobalSettings';
import {SettingsService} from '../../services/settings.service';
import {NotificationService} from '../../services/notification-service.service';

type BlacklistSettings = Pick<GlobalSettings, 'blacklist_timer' | 'blacklist_sources' | 'website_blacklist'>;

const loadedSettings: BlacklistSettings = {
  blacklist_timer: {days: 0, hours: 6, minutes: 0, seconds: 0},
  blacklist_sources: ['https://example.com/first.txt', 'https://example.com/second.txt'],
  website_blacklist: ['blocked.example.com', 'another.example.com'],
};

describe('AdminBlacklistComponent', () => {
  let component: AdminBlacklistComponent;
  let fixture: ComponentFixture<AdminBlacklistComponent>;
  let settings: BehaviorSubject<BlacklistSettings | undefined>;
  let saveGlobalSettings: jasmine.Spy;

  const host = () => fixture.nativeElement as HTMLElement;
  const values = (selector: string) =>
    Array.from(host().querySelectorAll<HTMLInputElement>(selector), input => input.value);
  const saveButton = () => host().querySelector<HTMLButtonElement>('button[type="submit"]');

  async function type(selector: string, value: string): Promise<void> {
    const input = host().querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function click(selector: string): Promise<void> {
    host().querySelector<HTMLButtonElement>(selector)!.click();
    await fixture.whenStable();
  }

  const addSource = async (url: string) => {
    await type('#blacklist-source-new', url);
    await click('app-entry-list[idPrefix="blacklist-source"] .add-entry button');
  };

  beforeEach(async () => {
    settings = new BehaviorSubject<BlacklistSettings | undefined>(undefined);
    saveGlobalSettings = jasmine.createSpy('saveGlobalSettings').and.returnValue(of({message: 'Saved'}));
    await TestBed.configureTestingModule({
      imports: [AdminBlacklistComponent],
      providers: [
        provideZonelessChangeDetection(),
        {provide: SettingsService, useValue: {settings$: settings.asObservable(), saveGlobalSettings}},
        {provide: NotificationService, useValue: {
          showSuccess: jasmine.createSpy('showSuccess'),
          showError: jasmine.createSpy('showError'),
        }},
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminBlacklistComponent);
    component = fixture.componentInstance;
  });

  it('neither claims the lists are empty nor lets them be edited while settings are loading', async () => {
    await fixture.whenStable();
    expect(host().querySelectorAll('.entries-empty').length).toBe(0);
    expect(host().querySelector('fieldset')?.disabled).toBeTrue();

    settings.next({...loadedSettings, blacklist_sources: [], website_blacklist: []});
    await fixture.whenStable();
    expect(host().querySelectorAll('.entries-empty').length).toBe(2);
    expect(host().querySelector('fieldset')?.disabled).toBeFalse();
  });

  it('renders blacklist entries arriving after the initial page load without navigation', async () => {
    await fixture.whenStable();
    settings.next(loadedSettings);
    await fixture.whenStable();

    expect(values('input[id^="blacklist-source-"]:not(#blacklist-source-new)')).toEqual(loadedSettings.blacklist_sources);
    expect(values('input[id^="blocked-site-"]:not(#blocked-site-new)')).toEqual(loadedSettings.website_blacklist);
    expect(saveButton()).toBeNull();
    expect(component.hasUnsavedChanges()).toBeFalse();
  });

  it('adds and removes entries and saves them with the untouched interval', async () => {
    settings.next(loadedSettings);
    await fixture.whenStable();

    await addSource('  https://example.org/drop.txt ');
    expect(host().textContent).toContain('New lists are downloaded as soon as you save.');
    await click('app-entry-list[idPrefix="blocked-site"] .remove-entry');
    expect(component.hasUnsavedChanges()).toBeTrue();

    await click('button[type="submit"]');
    expect(saveGlobalSettings).toHaveBeenCalledOnceWith({
      blacklist_timer: {days: 0, hours: 6, minutes: 0, seconds: 0},
      blacklist_sources: [...loadedSettings.blacklist_sources, 'https://example.org/drop.txt'],
      website_blacklist: ['another.example.com'],
    });
  });

  it('only announces what saving does for entries that are new', async () => {
    const message = () => host().querySelector('.save-bar__message')?.textContent?.trim();
    settings.next(loadedSettings);
    await fixture.whenStable();

    await click('app-entry-list[idPrefix="blacklist-source"] .remove-entry');
    await click('app-entry-list[idPrefix="blocked-site"] .remove-entry');
    expect(message()).toBe('You have unsaved changes.');
    await addSource('https://example.org/drop.txt');
    expect(message()).toContain('New lists are downloaded');
    // Already while typing, as Save includes what is still in the field.
    await type('#blocked-site-new', 'other.example.com');
    expect(message()).toContain('Saving also removes judges and scrape sources');
  });

  it('saves an entry that was typed but not added', async () => {
    settings.next(loadedSettings);
    await fixture.whenStable();
    const draft = host().querySelector<HTMLInputElement>('#blocked-site-new')!;
    draft.focus();
    await type('#blocked-site-new', ' typed.example.com ');
    const save = saveButton()!;
    save.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}));
    save.focus();
    save.dispatchEvent(new PointerEvent('pointerup', {bubbles: true}));
    save.click();
    expect(saveGlobalSettings).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      website_blacklist: [...loadedSettings.website_blacklist, 'typed.example.com'],
    }));
  });

  it('does not save a typed entry that has a problem', async () => {
    settings.next(loadedSettings);
    await fixture.whenStable();
    host().querySelector<HTMLInputElement>('#blacklist-source-new')!.focus();
    await type('#blacklist-source-new', 'not a url');
    saveButton()!.focus();
    saveButton()!.click();
    await fixture.whenStable();
    expect(saveGlobalSettings).not.toHaveBeenCalled();
    expect(host().querySelector('#blacklist-source-2')?.getAttribute('aria-invalid')).toBe('true');
  });

  it('saves the interval as days, hours, minutes and seconds', async () => {
    settings.next(loadedSettings);
    await fixture.whenStable();
    expect(host().querySelector<HTMLInputElement>('#refresh-interval')?.value).toBe('6');

    await type('#refresh-interval', '30');
    expect(host().textContent).toContain('Every 1 day 6 hours.');
    await click('button[type="submit"]');
    expect(saveGlobalSettings).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      blacklist_timer: {days: 1, hours: 6, minutes: 0, seconds: 0},
    }));
  });

  it('explains what an interval of zero means', async () => {
    settings.next({...loadedSettings, blacklist_timer: {days: 0, hours: 0, minutes: 0, seconds: 0}});
    await fixture.whenStable();
    expect(host().textContent).toContain('Not set. Maglane uses the default, every 6 hours.');
  });

  it('takes the user to an entry with a problem instead of saving', async () => {
    settings.next(loadedSettings);
    await fixture.whenStable();

    await addSource('https://cdn.blocked.example.com/list.txt');
    expect(host().textContent).toContain('cdn.blocked.example.com is on the website blacklist');
    await click('button[type="submit"]');
    expect(saveGlobalSettings).not.toHaveBeenCalled();
    expect(document.activeElement?.id).toBe('blacklist-source-2');

    host().querySelectorAll<HTMLButtonElement>('.remove-entry')[2].click();
    await fixture.whenStable();
    // Back to what is stored, so there is nothing to save.
    expect(host().querySelector('button[type="submit"]')).toBeNull();
    await addSource('https://lists.example.net/list.txt');
    await click('button[type="submit"]');
    expect(saveGlobalSettings).toHaveBeenCalledTimes(1);
  });

  it('discards unsaved changes', async () => {
    settings.next(loadedSettings);
    await fixture.whenStable();

    await click('.remove-entry');
    await type('#refresh-interval', '9');
    await type('#blocked-site-new', 'typed.example.com');
    await click('app-save-bar button[type="button"]');

    expect(component.form.getRawValue()).toEqual(loadedSettings);
    expect(host().querySelector<HTMLInputElement>('#refresh-interval')?.value).toBe('6');
    expect(host().querySelector<HTMLInputElement>('#blocked-site-new')?.value).toBe('');
    expect(component.hasUnsavedChanges()).toBeFalse();
  });

  it('keeps edits when other settings arrive and names the URLs a blocked website conflicts with', async () => {
    settings.next(loadedSettings);
    await fixture.whenStable();
    await type('#refresh-interval', '9');
    settings.next({...loadedSettings});
    await fixture.whenStable();
    expect(component.form.value.blacklist_timer?.hours).toBe(9);

    saveGlobalSettings.and.returnValue(throwError(() => ({error: {
      error: 'One or more configured URLs are not allowed', blocked_websites: {scrape_sites: ['https://another.example.com/x.txt']},
    }})));
    await click('button[type="submit"]');
    expect(TestBed.inject(NotificationService).showError).toHaveBeenCalledWith(
      'Failed to save blacklist settings: One or more configured URLs are not allowed: https://another.example.com/x.txt');
    expect(component.hasUnsavedChanges()).toBeTrue();
  });
});
