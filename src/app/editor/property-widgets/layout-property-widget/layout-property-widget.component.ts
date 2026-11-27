import { Component, Input, OnInit, inject, ChangeDetectionStrategy } from '@angular/core';
import {BlockType, LineStartType} from '../../../data-types/page/definitions';
import {LayoutPropertyWidgetService} from './layout-property-widget.service';
import {PageLine} from '../../../data-types/page/pageLine';
import {ActionsService} from '../../actions/actions.service';
import {ActionType} from '../../actions/action-types';

@Component({
    selector: 'app-layout-property-widget',
    templateUrl: './layout-property-widget.component.html',
    styleUrls: ['./layout-property-widget.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class LayoutPropertyWidgetComponent implements OnInit {
  service = inject(LayoutPropertyWidgetService);
  private actions = inject(ActionsService);

  readonly Type = BlockType;
  readonly StartType = LineStartType;
  @Input() pageLine: PageLine;

  ngOnInit() {
  }

  /**
   * The type of the selected region, or -- with nothing selected -- the type new regions get.
   * Setting it on a selected line moves that line into a new block of the requested type, the
   * same way the region type context menu does it.
   */
  get regionType(): BlockType {
    return this.pageLine ? this.pageLine.getBlock().type : this.service.regionType;
  }

  set regionType(type: BlockType) {
    if (!this.pageLine) {
      this.service.regionType = type;
      return;
    }
    const block = this.pageLine.getBlock();
    if (block.type === type) { return; }
    this.actions.startAction(ActionType.LayoutChangeType, [this.pageLine]);
    this.actions.attachLine(this.actions.addNewBlock(block.page, type), this.pageLine);
    this.actions.finishAction();
  }

  get isLyricsLine(): boolean {
    return this.pageLine && this.pageLine.getBlock().type === BlockType.Lyrics;
  }

  get reconstructed() {
    return this.pageLine.reconstructed;
  }

  set reconstructed(b: boolean) {
    this.actions.startAction(ActionType.StaffLinesHighlight, [this.pageLine]);
    this.actions.changeProperty(this.pageLine, 'reconstructed', this.pageLine.reconstructed, b);
    this.actions.finishAction();
  }

  get startType() {
    return this.pageLine.startType;
  }
  set startType(t: LineStartType) {
    this.actions.startAction(ActionType.LyricDocumentStart, [this.pageLine]);
    this.actions.changeProperty(this.pageLine, 'startType', this.pageLine.startType, t);

    this.actions.finishAction();
  }
}
