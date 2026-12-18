/*---------------------------------------------------------------------------------------------
 *  SyncTeX for the tab-vscode viewer of LaTeX Workshop: forward search reveals a place in the document,
 *  and a Ctrl/Cmd+click or double-click on a page asks for the place in the TeX source.
 *
 *  Coordinates are in PDF units from the top left of the page, like the records of LaTeX
 *  Workshop's SyncTeX parser and the messages of its full viewer (viewer/components/synctex.ts).
 *--------------------------------------------------------------------------------------------*/

import type { PageViewport } from 'pdfjs-dist';
import type { PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs';
import './synctex.css';

/** A record of forward SyncTeX: a point, or with `synctex.indicator` set to `rectangle`, a box with its top left at (`h`, `v` - `H`). */
interface SyncTeXRecord {
	readonly page: number;
	readonly x: number;
	readonly y: number;
	readonly indicator: boolean;
	readonly h?: number;
	readonly v?: number;
	readonly W?: number;
	readonly H?: number;
}

type SyncTeXMessage =
	| { readonly type: 'reveal'; readonly records: SyncTeXRecord | readonly SyncTeXRecord[] }
	| { readonly type: 'config'; readonly synctexKeybinding: 'ctrl-click' | 'double-click' };

interface PageView {
	readonly div: HTMLDivElement;
	readonly viewport: PageViewport;
}

export function registerSyncTeX(vscode: ReturnType<typeof acquireVsCodeApi>, viewer: PDFViewer, container: HTMLDivElement): void {
	let keybinding: 'ctrl-click' | 'double-click' = 'ctrl-click';

	/** Returns the place of a point of `pageView`, in SyncTeX coordinates, in the scrolled content of the container, in pixels. */
	function toContainerPoint(pageView: PageView, x: number, y: number): [number, number] {
		const [left, bottom] = pageView.viewport.convertToViewportPoint(x, y);
		const page = pageView.div.getBoundingClientRect();
		const box = container.getBoundingClientRect();
		return [
			container.scrollLeft + page.left - box.left + pageView.div.clientLeft + left,
			container.scrollTop + page.top - box.top + pageView.div.clientTop + pageView.viewport.height - bottom,
		];
	}

	/** Shows a mark that fades out, in the content of the container, so that pdf.js drawing the page again doesn't remove it. */
	function showIndicator(className: string, left: number, top: number, width = 0, height = 0): void {
		const indicator = document.createElement('div');
		indicator.className = `synctex-indicator ${className}`;
		indicator.style.left = `${left}px`;
		indicator.style.top = `${top}px`;
		if (width || height) {
			indicator.style.width = `${width}px`;
			indicator.style.height = `${height}px`;
		}
		indicator.addEventListener('animationend', () => indicator.remove());
		container.append(indicator);
	}

	function reveal(records: readonly SyncTeXRecord[]): void {
		let scrolled = false;
		for (const record of records) {
			const pageView: PageView | undefined = viewer.getPageView(record.page - 1);
			if (!pageView) {
				continue;
			}
			const box = record.h !== undefined && record.v !== undefined && record.W !== undefined && record.H !== undefined;
			const [left, top] = box ? toContainerPoint(pageView, record.h!, record.v! - record.H!) : toContainerPoint(pageView, record.x, record.y);
			// Like the full viewer, the place goes to 40% of the height of the view
			if (!scrolled) {
				scrolled = true;
				container.scrollTop = top - container.clientHeight * 0.4;
				if (left < container.scrollLeft || left > container.scrollLeft + container.clientWidth) {
					container.scrollLeft = left - container.clientWidth / 2;
				}
			}
			if (record.indicator && box) {
				const [right, bottom] = toContainerPoint(pageView, record.h! + record.W!, record.v!);
				showIndicator('rectangle', left, top, right - left, bottom - top);
			} else if (record.indicator) {
				showIndicator('circle', left, top);
			}
		}
	}

	function onClick(event: MouseEvent): void {
		const pageDiv = (event.target as Element).closest<HTMLElement>('.page[data-page-number]');
		if (!pageDiv || !container.contains(pageDiv)) {
			return;
		}
		const page = Number(pageDiv.dataset.pageNumber);
		const pageView: PageView | undefined = viewer.getPageView(page - 1);
		if (!pageView) {
			return;
		}
		const rect = pageDiv.getBoundingClientRect();
		const left = event.clientX - rect.left - pageDiv.clientLeft;
		const top = event.clientY - rect.top - pageDiv.clientTop;
		const pos = pageView.viewport.convertToPdfPoint(left, pageView.viewport.height - top);
		// The text around the click lets the extension find the column (LaTeX Workshop #1314)
		const selection = window.getSelection();
		const text = selection?.anchorNode?.nodeName === '#text' ? selection.anchorNode.textContent ?? '' : '';
		const offset = text ? selection!.anchorOffset : 0;
		vscode.postMessage({ type: 'synctex', page, pos, textBeforeSelection: text.substring(0, offset), textAfterSelection: text.substring(offset) });
	}

	container.addEventListener('click', event => {
		if (keybinding === 'ctrl-click' && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			onClick(event);
		}
	});
	container.addEventListener('dblclick', event => {
		if (keybinding === 'double-click') {
			onClick(event);
		}
	});

	window.addEventListener('message', ({ data }: MessageEvent<SyncTeXMessage>) => {
		switch (data.type) {
			case 'reveal': {
				const records = Array.isArray(data.records) ? data.records : [data.records as SyncTeXRecord];
				// Until all pages are known, pages have the size of the first one, and the position of the previous version of the file is restored then
				void viewer.pagesPromise?.then(() => reveal(records));
				break;
			}
			case 'config':
				keybinding = data.synctexKeybinding;
				break;
		}
	});
}
