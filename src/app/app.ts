import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CategoryBar } from './category-bar/category-bar';
import { Hero } from './hero/hero';
import { PhotoGrid } from './photo-grid/photo-grid';

@Component({
  selector: 'app-root',
  imports: [Hero, CategoryBar, PhotoGrid],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {}
