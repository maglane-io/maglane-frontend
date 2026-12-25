import { Directive } from '@angular/core';

@Directive({
	selector: 'div[hlmTableContainer]',
	host: {
		'data-slot': 'table-container',
		class: 'relative w-full overflow-x-auto',
	},
})
export class HlmTableContainer {}

/**
 * Directive to apply Shadcn-like styling to a <table> element.
 */
@Directive({
	selector: 'table[hlmTable]',
	host: {
		'data-slot': 'table',
		class: 'w-full caption-bottom text-sm',
	},
})
export class HlmTable {}

/**
 * Directive to apply Shadcn-like styling to a <thead> element
 * within an HlmTable context.
 */
@Directive({
	selector: 'thead[hlmTHead],thead[hlmTableHeader]',
	host: {
		'data-slot': 'table-header',
		class: '[&_tr]:border-b',
	},
})
export class HlmTHead {}

/**
 * Directive to apply Shadcn-like styling to a <tbody> element
 * within an HlmTable context.
 */
@Directive({
	selector: 'tbody[hlmTBody],tbody[hlmTableBody]',
	host: {
		'data-slot': 'table-body',
		class: '[&_tr:last-child]:border-0',
	},
})
export class HlmTBody {}

/**
 * Directive to apply Shadcn-like styling to a <tfoot> element
 * within an HlmTable context.
 */
@Directive({
	selector: 'tfoot[hlmTFoot],tfoot[hlmTableFooter]',
	host: {
		'data-slot': 'table-footer',
		class: 'bg-muted/50 border-t font-medium [&>tr]:last:border-b-0',
	},
})
export class HlmTFoot {}

/**
 * Directive to apply Shadcn-like styling to a <tr> element
 * within an HlmTable context.
 */
@Directive({
	selector: 'tr[hlmTr],tr[hlmTableRow]',
	host: {
		'data-slot': 'table-row',
		class: 'hover:bg-muted/50 data-[state=selected]:bg-muted border-b transition-colors has-aria-expanded:bg-muted/50',
	},
})
export class HlmTr {}

/**
 * Directive to apply Shadcn-like styling to a <th> element
 * within an HlmTable context.
 */
@Directive({
	selector: 'th[hlmTh],th[hlmTableHead]',
	host: {
		'data-slot': 'table-head',
		class: 'text-foreground h-10 px-2 text-start align-middle font-medium whitespace-nowrap [&:has([role=checkbox])]:pe-0',
	},
})
export class HlmTh {}

/**
 * Directive to apply Shadcn-like styling to a <td> element
 * within an HlmTable context.
 */
@Directive({
	selector: 'td[hlmTd],td[hlmTableCell]',
	host: {
		'data-slot': 'table-cell',
		class: 'p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pe-0',
	},
})
export class HlmTd {}

/**
 * Directive to apply Shadcn-like styling to a <caption> element
 * within an HlmTable context.
 */
@Directive({
	selector: 'caption[hlmCaption],caption[hlmTableCaption]',
	host: {
		'data-slot': 'table-caption',
		class: 'text-muted-foreground mt-4 text-sm',
	},
})
export class HlmCaption {}
