import {Component} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {FormArray, FormControl} from '@angular/forms';
import {EntryListComponent} from './entry-list.component';
import {EntryProblems} from './entry-problems';

@Component({
  imports: [EntryListComponent],
  template: `<app-entry-list idPrefix="source" noun="source" emptyText="No sources." [entries]="entries" [problems]="problems" />`,
})
class HostComponent {
  readonly entries = new FormArray(['https://a.example/x', 'nope'].map(value => new FormControl(value, {nonNullable: true})));
  readonly problems: EntryProblems = [null, 'Not an http or https URL'];
}

describe('EntryListComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let element: HTMLElement;

  const removeButtons = () => element.querySelectorAll<HTMLButtonElement>('.remove-entry');

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    element = fixture.nativeElement;
    await fixture.whenStable();
  });

  it('shows a problem next to its entry and counts them', () => {
    expect(element.querySelector('.problem-count')?.textContent).toBe('1 problem');
    const field = element.querySelector<HTMLInputElement>('#source-1')!;
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(element.querySelector('#' + field.getAttribute('aria-describedby'))?.textContent).toBe('Not an http or https URL');
    expect(element.querySelector('#source-0')?.getAttribute('aria-invalid')).toBe('false');
  });

  it('adds the trimmed entry on Enter and is ready for the next one', async () => {
    const draft = element.querySelector<HTMLInputElement>('#source-new')!;
    const press = () => {
      const event = new KeyboardEvent('keydown', {key: 'Enter', cancelable: true});
      draft.dispatchEvent(event);
      return event;
    };
    expect(press().defaultPrevented).toBeTrue();
    expect(fixture.componentInstance.entries.dirty).toBeFalse();

    const scroll = spyOn(draft, 'scrollIntoView');
    draft.focus();
    draft.value = '  https://b.example/x  ';
    draft.dispatchEvent(new Event('input'));
    press();
    await fixture.whenStable();
    // The longer list pushed the field down.
    expect(scroll).toHaveBeenCalled();
    expect(fixture.componentInstance.entries.value).toEqual(['https://a.example/x', 'nope', 'https://b.example/x']);
    expect(fixture.componentInstance.entries.dirty).toBeTrue();
    expect(draft.value).toBe('');
  });

  describe('with text left in the field', () => {
    const added = ['https://a.example/x', 'nope', 'https://b.example/x'];
    let draft: HTMLInputElement;
    let outside: HTMLButtonElement;

    const values = () => fixture.componentInstance.entries.value;
    const pointer = (type: string, target: HTMLElement) => target.dispatchEvent(new PointerEvent(type, {bubbles: true}));

    beforeEach(() => {
      outside = document.createElement('button');
      document.body.append(outside);
      draft = element.querySelector<HTMLInputElement>('#source-new')!;
      draft.focus();
      draft.value = 'https://b.example/x';
      draft.dispatchEvent(new Event('input'));
    });

    afterEach(() => outside.remove());

    it('counts it as a change before it becomes an entry', () => {
      expect(fixture.componentInstance.entries.dirty).toBeTrue();
      expect(values().length).toBe(2);
    });

    it('adds it when the focus moves on', async () => {
      outside.focus();
      expect(values()).toEqual(added);
      await fixture.whenStable();
      expect(draft.value).toBe('');
    });

    it('waits until a press elsewhere is released, so the page does not move under it', () => {
      pointer('pointerdown', outside);
      outside.focus();
      expect(values().length).toBe(2);
      pointer('pointerup', outside);
      expect(values()).toEqual(added);
    });

    it('adds it after a press elsewhere that leaves the focus in the field, as on iOS', () => {
      pointer('pointerdown', outside);
      pointer('pointerup', outside);
      expect(values()).toEqual(added);
    });

    it('keeps it while the user selects text in the field or switches windows', () => {
      pointer('pointerdown', draft);
      pointer('pointerup', outside);
      // The focus stays on the field when the window loses it.
      draft.dispatchEvent(new FocusEvent('blur'));
      expect(values().length).toBe(2);
      expect(draft.value).toBe('https://b.example/x');
    });

    it('adds it once with the Add button', async () => {
      const add = element.querySelector<HTMLButtonElement>('.add-entry button')!;
      pointer('pointerdown', add);
      add.focus();
      pointer('pointerup', add);
      add.click();
      await fixture.whenStable();
      expect(values()).toEqual(added);
    });
  });

  it('keeps focus in the list when entries are removed', async () => {
    expect(removeButtons()[0].getAttribute('aria-label')).toBe('Remove https://a.example/x');
    removeButtons()[0].click();
    await fixture.whenStable();
    expect(fixture.componentInstance.entries.value).toEqual(['nope']);
    expect(document.activeElement).toBe(removeButtons()[0]);

    removeButtons()[0].click();
    await fixture.whenStable();
    expect(element.querySelector('.entries-empty')?.textContent).toBe('No sources.');
    expect(document.activeElement?.id).toBe('source-new');
  });
});
