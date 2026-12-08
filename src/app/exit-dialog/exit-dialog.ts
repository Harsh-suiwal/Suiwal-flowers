import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { closeApp } from '../native-back';
import { NavStore } from '../nav.store';

/** "Close the app?" bottom sheet, shown when Back is pressed on Home. */
@Component({
  selector: 'app-exit-dialog',
  templateUrl: './exit-dialog.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExitDialog {
  protected readonly nav = inject(NavStore);

  protected stay(): void {
    this.nav.exitAsk.set(false);
  }

  protected close(): void {
    this.nav.exitAsk.set(false);
    void closeApp();
  }
}
