import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, input, output, viewChild } from '@angular/core';

/** Bottom sheet that asks for a group name. */
@Component({
  selector: 'app-name-sheet',
  templateUrl: './name-sheet.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NameSheet {
  readonly heading = input('New group');
  readonly initial = input('');
  readonly saved = output<string>();
  readonly closed = output<void>();
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  constructor() {
    afterNextRender(() => this.field().nativeElement.focus());
  }

  protected submit(value: string): void {
    const name = value.trim();
    if (name) this.saved.emit(name);
  }
}
