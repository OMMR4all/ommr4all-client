import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  ViewChild,
  ViewContainerRef,
  inject,
  NgZone, AfterViewChecked, DestroyRef
} from '@angular/core';
import {EditorTools, ToolBarStateService} from './tool-bar/tool-bar-state.service';
import {EditorService, PredictedEvent} from './editor.service';
import {ActivatedRoute, Router} from '@angular/router';
import {SheetOverlayComponent} from './sheet-overlay/sheet-overlay.component';
import {ActionsService} from './actions/actions.service';
import {AutoSaver} from './auto-saver';
import {ServerStateService} from '../server-state/server-state.service';
import {NotePropertyWidgetComponent} from './property-widgets/note-property-widget/note-property-widget.component';
import {ViewChangesService} from './actions/view-changes.service';
import {fromEvent, interval, Subscription} from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import {TaskStatusCodes} from './task';
import { HttpClient, HttpContext, HttpErrorResponse } from '@angular/common/http';
import {INTERACTIVE_AUTH} from '../authentication/http-context';
import {LyricsPasteToolDialogComponent} from './dialogs/lyrics-paste-tool-dialog/lyrics-paste-tool-dialog.component';
import {OverrideEditLockDialogComponent} from './dialogs/override-edit-lock-dialog/override-edit-lock-dialog.component';
import {ActionType} from './actions/action-types';
import {AlgorithmGroups} from '../book-view/book-step/algorithm-predictor-params';
import {PredictData, PredictDialogComponent} from './dialogs/predict-dialog/predict-dialog.component';
import {BlockType, Constants, LineStartType} from '../data-types/page/definitions';
import {PageLine} from '../data-types/page/pageLine';
import {Page} from '../data-types/page/page';
import {MusicSymbol} from '../data-types/page/music-region/symbol';
import {objIntoEnumMap} from '../utils/converting';
import {PolyLine, Size} from '../geometry/geometry';
import {BookPermissionFlag, BookPermissionFlags} from '../data-types/permissions';
import {Annotations} from '../data-types/page/annotations';
import {Sentence} from '../data-types/page/sentence';
import {BookDocumentsService} from '../book-documents.service';
import {WordDictionaryService} from './sheet-overlay/editor-tools/text-editor/text-editor-overlay/highlighted-word/word-dictionary.service';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {CollapsiblePanel, UserViewSettingsService} from '../user-view-settings.service';
import {PageAssignmentsService} from '../page-assignments.service';
import {ApiError, apiErrorFromHttpErrorResponse, ErrorCodes} from '../utils/api-error';
import {AuthenticationService} from '../authentication/authentication.service';


@Component({
    selector: 'app-editor',
    templateUrl: './editor.component.html',
    styleUrls: ['./editor.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class EditorComponent implements OnInit, OnDestroy, AfterViewChecked {
  private http = inject(HttpClient);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private actions = inject(ActionsService);
  editorService = inject(EditorService);
  private serverState = inject(ServerStateService);
  private modalDialog = inject(MatDialog);
  private viewRef = inject(ViewContainerRef);
  viewChanges = inject(ViewChangesService);
  private documentService = inject(BookDocumentsService);
  private changeDetector = inject(ChangeDetectorRef);
  toolbarStateService = inject(ToolBarStateService);
  dictionaryService = inject(WordDictionaryService);
  private userViewSettings = inject(UserViewSettingsService);
  private assignments = inject(PageAssignmentsService);
  private auth = inject(AuthenticationService);
  private snackBar = inject(MatSnackBar);
  private ngZone = inject(NgZone);
  private destroyRef = inject(DestroyRef);
  private _subscription = new Subscription();
  @ViewChild(SheetOverlayComponent) sheetOverlayComponent: SheetOverlayComponent;
  @ViewChild(NotePropertyWidgetComponent) notePropertyWidget: NotePropertyWidgetComponent;

  readonly TaskStatusCodes = TaskStatusCodes;
  readonly ET = EditorTools;

  /** Last failure of a lock request; shown as a dismissible card, cleared on recovery. */
  lockError: ApiError = null;
  /** Last failure of a page save; shown as a dismissible card, cleared on the next save. */
  saveError: ApiError = null;
  /** Last failure of the page load; shown instead of the loading spinner. */
  loadError: ApiError = null;

  private _pingStateInterval: any;
  public autoSaver: AutoSaver;
  editorCapturedMouse() { return this.sheetOverlayComponent ? this.sheetOverlayComponent.mouseCaptured() : false; }
  get editPage() {
    return this.editorService.pcgtsEditAquired;
  }
  get editOnly() {
    // edit page state if either pcgts edit lock was acquired, or user may edit but not save (e.g. demo user)
    const perms = new BookPermissionFlags(this.editorService.bookMeta.permissions);
    return !perms.has(BookPermissionFlag.Save) && perms.has(BookPermissionFlag.Edit);
  }
  get userIsAdmin() { return this.editorService.bookMeta.hasPermission(BookPermissionFlag.RightsAdmin); }

  /** Pages of this book assigned to the logged-in user (0 hides the jump button). */
  get assignedPageCount() {
    const index = this.assignments.stateVal;
    return index ? index.pagesOf(this.auth.username).size : 0;
  }

  /** Next page assigned to me, cyclically after the current one. */
  private jumpToNextAssignedPage() {
    const index = this.assignments.stateVal;
    if (!index) { return; }
    const mine = index.pagesOf(this.auth.username);
    const order = index.pageOrder;
    if (mine.size === 0 || order.length === 0) { return; }
    const current = this.editorService.pageCom.page;
    const currentIndex = order.indexOf(current);   // -1: scan from the start of the book
    for (let i = 1; i <= order.length; i++) {
      const label = order[(currentIndex + i + order.length) % order.length];
      if (mine.has(label) && label !== current) {
        this.router.navigate(['book', this.editorService.bookCom.book, 'page', label, 'edit']);
        return;
      }
    }
  }

  get previewCollapsed() { return this.userViewSettings.isPanelCollapsed('preview'); }
  get propertiesCollapsed() { return this.userViewSettings.isPanelCollapsed('properties'); }
  togglePreview() { this.togglePanel('preview'); }
  toggleProperties() { this.togglePanel('properties'); }
  private togglePanel(panel: CollapsiblePanel) {
    this.userViewSettings.setPanelCollapsed(panel, !this.userViewSettings.isPanelCollapsed(panel));
    this.changeDetector.markForCheck();
  }

  constructor() {
    const actions = this.actions;
    const editorService = this.editorService;
    const serverState = this.serverState;

    this.ngZone.runOutsideAngular(() => {
      this.autoSaver = new AutoSaver(actions, editorService, serverState);
    });
    this.editorService.currentPageChanged.pipe(
      takeUntilDestroyed()
    ).subscribe(() => {
      this.autoSaver.destroy();
      this.ngZone.runOutsideAngular(() => {
        this.autoSaver = new AutoSaver(this.actions, this.editorService, this.serverState);
      });
    });
  }

  ngOnDestroy(): void {
    this.autoSaver.destroy();
    this._subscription.unsubscribe();
    if (this._pingStateInterval) {
      clearInterval(this._pingStateInterval);
    }
    if (this.editorService.pageStateVal && this.editorService.pageStateVal.edit) {
      this.editorService.releaseLockSafely(this.editorService.pageCom);
    }
  }
  ngAfterViewChecked() {
    //console.log('Angular Tick: EditorComponent');
  }
  ngOnInit() {
    //this.editorService.load(this.route.snapshot.params.book_id, this.route.snapshot.params.page_id);
    this._subscription.add(this.route.paramMap.subscribe(params => {
      const bookId = params.get('book_id');
      const pageId = params.get('page_id');

       if (bookId !== this.editorService.bookCom.book || pageId !== this.editorService.pageCom.page) {
        this.editorService.select(bookId, pageId);
        this.documentService.select(bookId);
        this.dictionaryService.select(bookId);
      }
    }));
    this.editorService.loadBookDocumentState(this.route.snapshot.params.book_id);

    this._subscription.add(this.editorService.pageStateObs.subscribe(state => {
      // a state that is not the empty one means the load got through
      if (this.loadError && state && !state.zero) { this.loadError = null; }
      this.changeDetector.markForCheck();
    }));
    this._subscription.add(this.editorService.pageLoadFailed.subscribe(err => this.onPageLoadFailed(err)));
    this._subscription.add(this.editorService.pageSaveFailed.subscribe(err => {
      this.saveError = apiErrorFromHttpErrorResponse(err);
      this.changeDetector.markForCheck();
    }));
    this._subscription.add(this.editorService.pageSaved.subscribe(() => {
      if (this.saveError) { this.saveError = null; }
      // This component is OnPush and the tool bar's save state is bound from *its* template
      // ([savingPossible]="autoSaver.canSave"). Finishing a save changes that state from an
      // http callback, which marks nothing dirty, so without this the icon only switched to
      // the check mark on the next event that happened to mark the view -- a mouse move over
      // the sheet, or the 5 s lock poll -- which looked like a save taking seconds.
      this.changeDetector.markForCheck();
    }));
    this._subscription.add(this.editorService.pageStateObs.subscribe(page => {
      this.pollStatus();
    }));
    this._subscription.add(this.auth.sessionEndedObs.subscribe(() => this.onSessionEnded()));
    this.ngZone.runOutsideAngular(() => {
      interval(5000).pipe(
        takeUntilDestroyed(this.destroyRef) // Automatically stops ticking when component dies!
      ).subscribe(() => {
        this.ngZone.run(() => this.pollStatus());
      });
    });
    this._subscription.add(this.toolbarStateService.runStaffDetection.subscribe(() => this.openStaffDetectionDialog()));
    this._subscription.add(this.toolbarStateService.runStaffLineCorrection.subscribe(
      () => this.openPredictionDialog(AlgorithmGroups.StaffLinesCorrection)));
    this._subscription.add(this.toolbarStateService.runSymbolDetection.subscribe(() => this.openSymbolDetectionDialog()));
    this._subscription.add(this.toolbarStateService.runCharacterRecognition.subscribe(() => this.openPredictionDialog(AlgorithmGroups.Text)));

    this._subscription.add(this.toolbarStateService.runLayoutAnalysis.subscribe(() => this.openLayoutAnalysisDialog()));
    this._subscription.add(this.toolbarStateService.editorToolChanged.subscribe(() => this.changeDetector.markForCheck()));
    this._subscription.add(this.toolbarStateService.runLyricsPasteTool.subscribe(() => this.openLyricsPasteTool()));
    this._subscription.add(this.toolbarStateService.requestEditPage.subscribe(() => this.requestEditPage()));
    this._subscription.add(this.toolbarStateService.runJumpToNextAssigned.subscribe(() => this.jumpToNextAssignedPage()));
    this._subscription.add(this.assignments.stateObs.subscribe(() => this.changeDetector.markForCheck()));
    this._subscription.add(this.toolbarStateService.runAutoSyllable.subscribe(() => this.openPredictionDialog(AlgorithmGroups.Syllables)));
    this._subscription.add(this.toolbarStateService.runEnd2End.subscribe(() => this.openPredictionDialog(AlgorithmGroups.End2End)));
    this._subscription.add(this.serverState.connectedToServer.subscribe(() => {
    }));
    this._subscription.add(this.serverState.disconnectedFromServer.subscribe(() => {
    }));
    this._subscription.add(this.actions.actionCalled.subscribe(
      action => {
        if (action === ActionType.Undo || action === ActionType.Redo) {
          this.sheetOverlayComponent.currentEditorTool.redraw();
        }
      }
    ));
    this.ngZone.runOutsideAngular(() => {
      fromEvent(document, 'mousemove').pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe(() => {
        this.editorService.actionStatistics.tick();
      });
    });

  }


  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent) {
    // Match for undo redy (mac also meta key)
    if ((event.code === 'KeyZ' || event.code === 'KeyY') && (event.ctrlKey || event.metaKey)) {
      this.sheetOverlayComponent.toIdle();
      if (event.shiftKey && event.code === 'KeyZ' || !event.shiftKey && event.code === 'KeyY') {
        this.actions.redo();
      } else {
        this.actions.undo();
      }
      event.preventDefault();
    }
  }

  /**
   * The page could not be loaded. Without a session that is not an error to report but a
   * login to ask for -- the editor URL is a perfectly reasonable thing to open or reload
   * while logged out, and nothing is in memory that a navigation could lose. Everything
   * else becomes a card, since the editor otherwise shows its loading spinner forever.
   */
  private onPageLoadFailed(err: HttpErrorResponse) {
    const apiError = apiErrorFromHttpErrorResponse(err);
    if (apiError.errorCode === ErrorCodes.NotAuthenticated) {
      this.router.navigate(['/login'], {queryParams: {redirect: this.router.url.split('?')[0]}});
      return;
    }
    this.loadError = apiError;
    this.changeDetector.markForCheck();
  }

  /**
   * A session that ended (expiry, idle timeout) leaves an unusable editor behind: the page
   * image and every content request carry the token, so nothing loads, nothing saves, and
   * the snackbar that says so is long gone by the time someone who stepped away comes back
   * -- the idle timeout fires after an hour. Go to the login page instead, which returns
   * here once they are logged in again.
   *
   * Except with edits still in memory: there the snackbar is the lossless path (and the save
   * itself asks for the password instead of ending the session, see
   * AuthenticationService.recoverSession). Both conditions are approximations -- the action
   * counter is reset when an auto-save is *started* and `saved` only reports the last
   * attempt -- so they err towards staying, which costs a click, not the work.
   */
  private onSessionEnded() {
    const state = this.editorService.pageStateVal;
    if (this.autoSaver && this.autoSaver.actionsSinceLastSave > 0) { return; }
    if (state && !state.zero && !state.saved) { return; }
    this.router.navigate(['/login'], {queryParams: {redirect: this.router.url.split('?')[0]}});
  }

  private pollStatus() {
    if (this.editorService.pageStateVal.zero) { return; }
    if (!this.editorService.bookMeta.hasPermission(BookPermissionFlag.Save)) { return; }
    this.http.get<{locked: boolean}>(this.editorService.pageCom.lock_url(), {}).subscribe(
      r => {
        this.editorService.pageStateVal.edit = r.locked;
        if (this.lockError) { this.lockError = null; this.changeDetector.markForCheck(); }
      },
      e => {
        // a failed poll means "we don't know", not "you lost the lock": dropping edit mode
        // here would silently remove the whole tool bar on any server hiccup
        this.lockError = apiErrorFromHttpErrorResponse(e);
        this.changeDetector.markForCheck();
      }
    );
  }

  private requestEditPage(force = false) {
    if (this.editorService.pageStateVal.progress.isVerified()) { return false; }
    if (!this.editorService.bookMeta.hasPermission(BookPermissionFlag.Save)) { return; }
    // the user just asked to edit this page, so an expired session is worth a prompt here;
    // the poll above deliberately stays silent
    this.http.put<{locked: boolean, first_name: string, last_name: string, email: string}>(
      this.editorService.pageCom.lock_url(), {force},
      {context: new HttpContext().set(INTERACTIVE_AUTH, true)}).subscribe(
      r => {
        this.editorService.pageStateVal.edit = r.locked;
        if (!r.locked) {
          // locked by another user, request to override
          this.modalDialog.open(OverrideEditLockDialogComponent, {
            width: '300px',
            disableClose: false,
            data: r,
          }).afterClosed().subscribe(forceRetry => {
            if (forceRetry) {
              this.requestEditPage(forceRetry);
            }
          });
        }
        if (this.lockError) { this.lockError = null; this.changeDetector.markForCheck(); }
      },
      e => {
        this.lockError = apiErrorFromHttpErrorResponse(e);
        this.changeDetector.markForCheck();
      }
    );
  }

  private openPredictionDialog(group: AlgorithmGroups) {
    const state = this.editorService.pageStateVal;
    if (!state) { return; }

    const data: PredictData = {
      pageState: state,
      algorithmGroup: group,
    };

    // Save first so the stored page matches what we are about to send. The
    // prediction itself runs on the posted pcgts, but chaining steps (layout ->
    // symbols, text -> syllables) also relies on derived state on disk, and
    // autosave only fires every 25 actions or 5 minutes.
    this.editorService.save(() => {
      this.modalDialog.open(PredictDialogComponent, {
        width: '600px',
        disableClose: true,
        data,
      }).afterClosed().subscribe((r) => {
        this.handleDialogResult({pageState: state, group, result: r, data});
      });
    });
  }

  private handleDialogResult(p: PredictedEvent) {
    if (!p) { return; }
    if (p.group === AlgorithmGroups.StaffLines) {
      if (!p.result.staffs) {
        console.error('No staff transmitted');
      } else {
        this.actions.startAction(ActionType.StaffLinesAutomatic);
        this.actions.clearAllStaves(p.data.pageState.pcgts.page);
        p.result.staffs.forEach(json => {
          const mr = this.actions.addNewBlock(p.data.pageState.pcgts.page, BlockType.Music);
          const staff = PageLine.fromJson(json, mr);
          staff.detachFromParent();
          this.actions.attachLine(mr, staff);
        });
        this.actions.finishAction();
      }
    } else if (p.group === AlgorithmGroups.StaffLinesCorrection) {
      if (!p.result || !p.result.lines) {
        console.error('No staff line corrections transmitted.');
      } else {
        const shifted = this.applyStaffLineCorrection(
          p.data.pageState.pcgts.page, p.result.lines, p.result.moveSymbols !== false);
        // a run that finds every stave already in place changes nothing on screen, which is
        // indistinguishable from the step not having run at all
        this.snackBar.open(shifted === 0
            ? $localize`:@@staffLineCorrectionNoChange:All staves already sit on their staff lines, nothing was moved.`
            : $localize`:@@staffLineCorrectionApplied:${shifted}:count: stave(s) were moved onto their staff lines.`,
          $localize`:@@snackBarDismiss:Close`, {duration: 5000});
      }
    } else if (p.group === AlgorithmGroups.Layout) {
      if (!p.result.blocks) {
        console.error('No blocks transmitted.');
      } else {
        this.actions.startAction(ActionType.LayoutAutomatic);
        this.actions.clearAllLayout(p.data.pageState.pcgts.page);
        objIntoEnumMap<BlockType, {id: string, coords: string, start: boolean}[]>(p.result.blocks, new Map(), BlockType, false).
        forEach((trs, type) => {
          trs.forEach(block => {
            if (type === BlockType.Music) {
              let targetMr = p.data.pageState.pcgts.page.musicLineById(block.id);
              if (!targetMr) {
                const newMr = this.actions.addNewBlock(p.data.pageState.pcgts.page, BlockType.Music);
                targetMr = this.actions.addNewLine(newMr);
              }
              this.actions.changePolyLine(targetMr.coords, targetMr.coords, PolyLine.fromString(block.coords));
              this.actions.caller.pushChangedViewElement(targetMr);
            } else {
              const newTr = this.actions.addNewBlock(p.data.pageState.pcgts.page, type);
              const newTl = this.actions.addNewLine(newTr);
              this.actions.changePolyLine(newTl.coords, newTl.coords, PolyLine.fromString(block.coords));
              this.actions.changeProperty(newTl, 'startType', newTl.startType,
                block.start ? LineStartType.Chant : LineStartType.None);
            }
          });
        });
        this.actions.finishAction();
      }
    } else if (p.group === AlgorithmGroups.Symbols) {
      if (!p.result.musicLines) { console.error('No symbols transmitted.');
      } else {
        this.actions.startAction(ActionType.SymbolsAutomatic);
        this.actions.clearAllSymbols(p.data.pageState.pcgts.page);
        p.result.musicLines.forEach(
          ml => {
            const musicLine = p.data.pageState.pcgts.page.musicLineById(ml.id);
            const symbols = ml.symbols.map(s => MusicSymbol.fromJson(s));
            symbols.forEach(s => {
              this.actions.attachSymbol(musicLine, s);
              s.snappedCoord = s.computeSnappedCoord();
            });
          }
        );
        if (!p.result.debugSymbols) {
          console.error('No debug symbols transmitted.');
        } else {

          p.result.debugSymbols.forEach(
            ml => {
              const musicLine = p.data.pageState.pcgts.page.musicLineById(ml.id);
              const symbols = ml.symbols.map(s => MusicSymbol.fromJson(s, null, true));
              symbols.forEach(s => {
                this.actions.attachSymbol(musicLine, s);
                s.snappedCoord = s.computeSnappedCoord();
              });
            }
          );
        }
        this.actions.finishAction();
      }
    } else if (p.group === AlgorithmGroups.Syllables) {
      if (!p.result.annotations) {
        console.error('No syllables transmitted.');
      } else {
        this.actions.startAction(ActionType.SyllablesAutomatic);
        const page = p.data.pageState.pcgts.page;
        const annotations = Annotations.fromJson(p.result.annotations, page);
        this.actions.clearAllAnnotations(page.annotations);
        this.actions.changeArray(page.annotations.connections, page.annotations.connections, annotations.connections);
        annotations.connections.forEach(c => {
          this.actions.caller.pushChangedViewElement(c.musicRegion, c.textRegion);
          c.syllableConnectors.forEach(sc => this.actions.caller.pushChangedViewElement(sc.neume, sc.syllable, sc.textLine));
        });
        this.actions.finishAction();
      }
    } else if (p.group === AlgorithmGroups.Text) {
      if (!p.result.textLines) {
        console.error('No text lines transmitted');
      } else {
        this.actions.startAction(ActionType.LyricsEdit);
        p.result.textLines.forEach(tl => {
          const line = p.data.pageState.pcgts.page.textLineById(tl.id);
          const newSentence = new Sentence(Sentence.textToSyllables(tl.sentence));
          this.actions.changeLyrics(line, newSentence, true);
        });
        this.actions.finishAction();
      }
    } else if (p.group === AlgorithmGroups.End2End) {
      if (!p.result.musicLines) {
        console.error('No end-to-end result transmitted.');
      } else {
        // symbols, lyrics and syllable connections are applied in one undoable action
        const page = p.data.pageState.pcgts.page;
        this.actions.startAction(ActionType.End2EndAutomatic);
        this.actions.clearAllSymbols(page);
        p.result.musicLines.forEach(
          ml => {
            const musicLine = page.musicLineById(ml.id);
            const symbols = ml.symbols.map(s => MusicSymbol.fromJson(s));
            symbols.forEach(s => {
              this.actions.attachSymbol(musicLine, s);
              s.snappedCoord = s.computeSnappedCoord();
            });
          }
        );
        // a chant or strophe starting mid-line splits a lyric line: the source line comes first
        // with its new coords, the lines split from it follow and are attached to its block
        (p.result.textLines || []).forEach(tl => {
          let line = page.textLineById(tl.id);
          if (tl.splitFrom) {
            const block = page.textRegionById(tl.blockId);
            line = PageLine.fromJson({id: tl.id, coords: tl.coords, startType: tl.startType}, block);
            line.detachFromParent();
            this.actions.attachLine(block, line);
          } else {
            if (tl.coords) {
              this.actions.changePolyLine(line.coords, line.coords, PolyLine.fromString(tl.coords));
              this.actions.caller.pushChangedViewElement(line);
            }
            if (tl.startType) {
              this.actions.changeProperty(line, 'startType', line.startType, tl.startType as LineStartType);
            }
          }
          // fromJson keeps the server-generated syllable ids, which the annotations reference
          this.actions.changeLyrics(line, Sentence.fromJson(tl.syllables), true);
        });
        if (p.result.annotations) {
          const annotations = Annotations.fromJson(p.result.annotations, page);
          this.actions.clearAllAnnotations(page.annotations);
          this.actions.changeArray(page.annotations.connections, page.annotations.connections, annotations.connections);
          annotations.connections.forEach(c => {
            this.actions.caller.pushChangedViewElement(c.musicRegion, c.textRegion);
            c.syllableConnectors.forEach(sc => this.actions.caller.pushChangedViewElement(sc.neume, sc.syllable, sc.textLine));
          });
        }
        this.actions.finishAction();
      }
    }
    this.editorService.predicted.emit(p);
  }


  /**
   * Moves the corrected staves by the offsets the server reported.
   *
   * Only the y of the points a stave already has changes -- no staff line is replaced, so
   * every id, symbol and text of the page survives the correction and undo works as usual.
   */
  private applyStaffLineCorrection(page: Page, lines: {id: string, dy: number}[], moveSymbols: boolean): number {
    const corrections = lines.filter(l => l.dy !== 0);
    if (corrections.length === 0) { return 0; }

    this.actions.startAction(ActionType.StaffLinesCorrectPosition);
    let applied = 0;
    corrections.forEach(l => {
      const musicLine = page.musicLineById(l.id);
      if (!musicLine) { return; }
      // the server reports the shift in the stored coordinates, the editor works scaled
      const shift = new Size(0, l.dy * Constants.GLOBAL_SCALING);

      const translated = (pl: PolyLine) => { const c = pl.deepCopy(); c.translateLocal(shift); return c; };
      musicLine.staffLines.forEach(sl => this.actions.changePolyLine(sl.coords, sl.coords, translated(sl.coords)));
      this.actions.changePolyLine(musicLine.coords, musicLine.coords, translated(musicLine.coords));

      const symbols = musicLine.symbols.concat(musicLine.additionalSymbols);
      if (moveSymbols) {
        // keep every symbol where it is relative to its stave, so no pitch changes
        symbols.forEach(s => this.actions.changePoint(s.coord, s.coord, s.coord.translate(shift)));
      }
      // the position in the staff is derived from the coordinates, but the snapped
      // coordinate the overlay draws is cached and has to be recomputed either way
      symbols.forEach(s => this.actions.updateSymbolSnappedCoord(s));
      this.actions.caller.pushChangedViewElement(musicLine);
      this.viewChanges.request([musicLine, ...musicLine.staffLines]);
      applied += 1;
    });
    this.actions.finishAction();
    return applied;
  }

  private openStaffDetectionDialog() {
    this.openPredictionDialog(AlgorithmGroups.StaffLines);
  }

  private openSymbolDetectionDialog() {
    this.openPredictionDialog(AlgorithmGroups.Symbols);
  }

  private openLayoutAnalysisDialog() {
    this.openPredictionDialog(AlgorithmGroups.Layout);
  }

  private openLyricsPasteTool() {
    this.modalDialog.open(LyricsPasteToolDialogComponent, {
      disableClose: false,
      width: '600px',
      data: {
        page: this.editorService.pcgts.page,
      }
    }).afterClosed().subscribe( (r) => {
        if (r) {
          this.toolbarStateService.currentEditorTool = EditorTools.Syllables;

          if (r.assignSyllables) {
            this.openPredictionDialog(AlgorithmGroups.Syllables);
          }
        }
      }
    );
  }

  routeToEditor() {
    this.router.navigate(['book', this.editorService.bookCom.book, 'page', this.editorService.pageCom.page, 'view']);

  }
}
