import {
  ChangeDetectionStrategy,
  Component,
  provideZonelessChangeDetection,
  signal,
  viewChild,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { VirtualScrollerComponent } from './ngx-virtual-scroller.component';
import { waitFrames } from '../testing/paint-probe';

const COLUMNS = 10;
const VIEWPORT_HEIGHT = 300;
const range = (count: number) => Array.from({ length: count }, (_, i) => i);

@Component({
  selector: 'vs-scroll-to-index-host',
  imports: [VirtualScrollerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    virtual-scroller {
      display: block;
      width: 400px;
      height: ${VIEWPORT_HEIGHT}px;
    }
    .items {
      display: grid;
    }
  `,
  template: `
    <virtual-scroller
      #scroll
      [items]="items()"
      [enableUnequalChildrenSizes]="unequal()"
      [bufferAmount]="0"
    >
      <div
        class="items"
        #container
        [style.grid-template-columns]="'repeat(' + columns() + ', 1fr)'"
      >
        @for (item of scroll.viewPortItems; track item) {
          <div [attr.data-index]="item" [style.height.px]="itemHeight(item)">{{ item }}</div>
        }
      </div>
    </virtual-scroller>
  `,
})
class ScrollToIndexHost {
  readonly items = signal(range(0));
  readonly columns = signal(COLUMNS);
  readonly rowHeight = signal(40);
  readonly unequal = signal(false);
  readonly scroller = viewChild.required(VirtualScrollerComponent);

  itemHeight(item: number): number {
    return this.unequal() ? 30 + (item % 7) * 15 : this.rowHeight();
  }
}

describe('scrollToIndex', () => {
  let fixture: ComponentFixture<ScrollToIndexHost>;
  let host: ScrollToIndexHost;

  const settle = async () => {
    await fixture.whenStable();
    await waitFrames(12);
    await fixture.whenStable();
  };
  const element = () =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('virtual-scroller')!;
  /** Distance from the top of the viewport to the top of the item */
  const itemTop = (index: number) =>
    element().querySelector(`[data-index="${index}"]`)!.getBoundingClientRect().top -
    element().getBoundingClientRect().top;
  /** The first item with at least a pixel on screen */
  const firstVisibleIndex = () => {
    const top = element().getBoundingClientRect().top;
    const visible = Array.from(element().querySelectorAll<HTMLElement>('[data-index]')).find(
      (item) => item.getBoundingClientRect().bottom - top >= 1,
    );
    return Number(visible!.dataset['index']);
  };
  const create = async (options: {
    count: number;
    columns?: number;
    rowHeight?: number;
    unequal?: boolean;
  }) => {
    fixture = TestBed.createComponent(ScrollToIndexHost);
    host = fixture.componentInstance;
    host.columns.set(options.columns ?? COLUMNS);
    host.rowHeight.set(options.rowHeight ?? 40);
    host.unequal.set(options.unequal ?? false);
    host.items.set(range(options.count));
    await settle();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  });

  afterEach(() => fixture.destroy());

  // 21,883 items leave 3 in the last row; 40.3px and 276.39px rows can't be reached exactly by a snapped scrollTop
  for (const rowHeight of [40, 40.3, 276.39]) {
    for (const count of [21_880, 21_883]) {
      it(`reports the first visible item: ${count} items, ${rowHeight}px rows`, async () => {
        await create({ count, rowHeight });

        for (const row of [1, 101, 777, 1500, 2100]) {
          host.scroller().scrollToIndex(row * COLUMNS, true, 0, 0);
          await settle();

          expect(Math.abs(itemTop(row * COLUMNS))).toBeLessThan(1.5);
          expect(host.scroller().viewPortInfo.startIndex).toBe(row * COLUMNS);
        }
      });
    }
  }

  it('reports the first visible item at the end of the list', async () => {
    for (const count of [1000, 1003]) {
      await create({ count });

      host.scroller().scrollToIndex(count - 1, true, 0, 0);
      await settle();

      expect(element().scrollTop).toBe(element().scrollHeight - element().clientHeight);
      expect(host.scroller().viewPortInfo.startIndex).toBe(firstVisibleIndex());
      expect(host.scroller().viewPortInfo.endIndex).toBe(count - 1);
      fixture.destroy();
    }
  });

  it('leaves the reader alone when they scroll right after it', async () => {
    await create({ count: 21_883 });

    for (const frames of [0, 1, 2, 3, 4, 6, 8]) {
      host.scroller().scrollToIndex(5000, true, 0, 0);
      await waitFrames(frames);
      element().scrollTop += 700;
      const position = element().scrollTop;
      await settle();

      expect(element().scrollTop, `${frames} frames later`).toBe(position);
    }
  });

  it('goes to the last index when called twice in a row', async () => {
    await create({ count: 21_883 });

    host.scroller().scrollToIndex(5000, true, 0, 0);
    host.scroller().scrollToIndex(12_000, true, 0, 0);
    await settle();
    await settle();

    expect(itemTop(12_000)).toBe(0);
  });

  it('calls the callback once, wherever it ends up', async () => {
    await create({ count: 21_883 });
    let calls = 0;

    host.scroller().scrollToIndex(5000, true, 0, 0, () => ++calls);
    await settle();
    expect(calls, 'arrived').toBe(1);

    host.scroller().scrollToIndex(21_882, true, 0, 0, () => ++calls);
    await settle();
    expect(calls, 'stopped at the end').toBe(2);

    host.scroller().scrollToIndex(5000, false, 0, 0, () => ++calls);
    await settle();
    expect(calls, 'aligned to the end').toBe(3);

    host.scroller().scrollToIndex(9000, true, 0, 0, () => ++calls);
    element().scrollTop += 700;
    await settle();
    expect(calls, 'the reader scrolled').toBe(4);
  });

  it('corrects its position as unequal items are measured', async () => {
    await create({ count: 2000, columns: 1, unequal: true });

    for (const index of [700, 1500, 300]) {
      host.scroller().scrollToIndex(index, true, 0, 0);
      await settle();
      await settle();

      expect(Math.abs(itemTop(index)), `item ${index}`).toBeLessThan(1.5);
      expect(host.scroller().viewPortInfo.startIndex).toBe(index);
    }
  });
});
