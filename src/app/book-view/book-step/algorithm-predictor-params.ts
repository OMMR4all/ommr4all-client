import {PageCount, PageSelection} from './page-selection';
import {Document} from "../../book-documents";

export enum AlgorithmTypes {
  Preprocessing = 'preprocessing',
  StaffLinesPC = 'staff_lines_pc',
  StaffLinePCTorch = 'staff_lines_pc_torch',
  StaffLinesCorrection = 'staff_lines_correction',
  LayoutSimpleBoundingBoxes = 'layout_simple_bounding_boxes',
  LayoutComplexStandard = 'layout_complex_standard',
  LayoutSimpleLyrics = 'layout_simple_lyrics',
  LayoutDropCapitalYolo = 'layout_drop_capital_yolo',
  DOCUMENTALIGNMENT = 'document_alignment',

  SymbolsPC = 'symbols_pc',
  SymbolsPCTorch = 'symbols_pc_torch',
  SymbolsYolo = 'symbols_yolo',

  SymbolsSQ2SQNautilus = 'symbols_sequence_to_sequence_nautilus',
  SymbolsSQ2SQGuppy = 'symbols_sequence_to_sequence_guppy',

  TextCalamari = 'text_calamari',
  TextDocuments = 'text_documents',
  TextNautilus = 'text_nautilus',
  TextGuppy = 'text_guppy',
  TextLLM = 'text_llm',

  TEXTDOCUMENTCORRECTOR = 'text_documents_corrector',

  SyllablesFromText = 'syllables_from_text',
  SyllablesFromTextTorch = 'syllables_from_text_torch',

  SyllablesInOrder = 'syllables_in_order',

  LayoutConnectedComponentsSelection = 'layout_connected_components_selection',

  Postprocessing = 'postprocessing',

  SymbolPatternMatcher = 'symbols_pattern_matcher',
  Train_Symbols = 'train_symbols',
  DocumentsExport = 'documents_export',
  // book wide re-derivation of the position in staff of every symbol; not a prediction step
  ReapplyPositionInStaff = 'reapply_position_in_staff',

  End2EndSwin = 'end2end_swin',
  End2EndConvNeXt = 'end2end_convnext',
  Train_End2End = 'train_end2end',
  Train_End2End_ConvNeXt = 'train_end2end_convnext',
}

export enum AlgorithmGroups {
  Preprocessing = 'preprocessing',
  StaffLines = 'stafflines',
  // Own group although the server files the step under the staff line lock: it consumes
  // staff lines instead of producing them, so it is a step of its own in the workflow
  // (see oneClickPipelineGroups) and never an alternative to the staff line detection.
  StaffLinesCorrection = 'stafflines_correction',
  Layout = 'layout',
  Symbols = 'symbols',
  Text = 'text',
  Tools = 'tools',
  Documents = 'documents',
  Syllables = 'syllables',
  End2End = 'end2end',
  Search = 'search',
  Postprocessing = 'postprocessing',
}

export interface AlgorithmMeta {
  label: string;
  description: string;
  default?: boolean;
  // Whether this step loads a trained model, i.e. whether a model can be picked for
  // it. Mirrors AlgorithmTypes.uses_model() on the server (omr/steps/algorithmtypes.py);
  // keep the two in sync when adding an algorithm. Rule based steps, pure tools,
  // pre-/postprocessing and the remotely served LLM transcription use no model.
  usesModel?: boolean;
  // Pipeline stages (AlgorithmGroups) that must be produced by earlier workflow
  // steps before this algorithm can run.
  requires?: AlgorithmGroups[];
  // Pipeline stages this algorithm produces. An algorithm may produce several
  // stages at once (e.g. a page-level model covering layout and text).
  produces?: AlgorithmGroups[];
}

export const metaForAlgorithmType = new Map<AlgorithmTypes, AlgorithmMeta>([
    [AlgorithmTypes.Preprocessing, {label: 'Preprocessing', description: '', default: true,
      requires: [], produces: [AlgorithmGroups.Preprocessing]}],
    [AlgorithmTypes.StaffLinesPC, {usesModel: true, label: 'Staff lines', description: '', default: true,
      requires: [AlgorithmGroups.Preprocessing], produces: [AlgorithmGroups.StaffLines]}],
    [AlgorithmTypes.StaffLinePCTorch, {usesModel: true, label: 'Staff lines', description: '', default: true,
      requires: [AlgorithmGroups.Preprocessing], produces: [AlgorithmGroups.StaffLines]}],

    [AlgorithmTypes.StaffLinesCorrection, {
      label: 'Staff line correction',
      description: 'Corrects staves that were detected with the right shape but sit a little too high or too low: ' +
        'each stave is moved vertically by a few pixels until its staff lines cover as much ink as possible. ' +
        'The shape of the staff lines, the symbols and the text of the page are left untouched.',
      default: true,
      requires: [AlgorithmGroups.StaffLines], produces: [AlgorithmGroups.StaffLinesCorrection]}],

    [AlgorithmTypes.LayoutSimpleBoundingBoxes, {usesModel: true, label: 'Simple layout', description: '', default: false,
      requires: [AlgorithmGroups.StaffLines], produces: [AlgorithmGroups.Layout]}],
    [AlgorithmTypes.LayoutComplexStandard, {
      usesModel: true,
      label: 'Complex layout',
      description: 'The complex layout tries to find and accurately bound lyrics and music regions, but also drop capitals, page numbers, ' +
        'or para texts. A complex layout is only necessary if an accurate layout is desired which however is not necessary for a ' +
        'transcription of melody and syllables.',
      default: false,
      requires: [AlgorithmGroups.StaffLines], produces: [AlgorithmGroups.Layout]
    }],
    [AlgorithmTypes.LayoutSimpleLyrics, {
      usesModel: true,
      label: 'Simple lyrics layout',
      description: 'The simple lyrics layout generates a rudimentary layout based on the staff lines: the area between two staves is ' +
        'chosen as lyrics region. Other region types such as page numbers or drop capitals are not detected. ' +
        'This layout is simple, yet sufficient for any other algorithm or processing.',
      default: true,
      requires: [AlgorithmGroups.StaffLines], produces: [AlgorithmGroups.Layout]}],
    [AlgorithmTypes.SymbolsPC, {usesModel: true, label: 'Symbols', description: '', default: true,
      requires: [AlgorithmGroups.StaffLines, AlgorithmGroups.Layout], produces: [AlgorithmGroups.Symbols]}],
    [AlgorithmTypes.SymbolsPCTorch, {usesModel: true, label: 'Segmentation', description: '', default: true,
      requires: [AlgorithmGroups.StaffLines, AlgorithmGroups.Layout], produces: [AlgorithmGroups.Symbols]}],

  [AlgorithmTypes.SymbolsSQ2SQNautilus, {usesModel: true, label: 'S2S', description: '', default: false,
    requires: [AlgorithmGroups.StaffLines, AlgorithmGroups.Layout], produces: [AlgorithmGroups.Symbols]}],
  [AlgorithmTypes.SymbolsSQ2SQGuppy, {usesModel: true, label: 'S2S (Guppy)', description: '', default: false,
    requires: [AlgorithmGroups.StaffLines, AlgorithmGroups.Layout], produces: [AlgorithmGroups.Symbols]}],
  [AlgorithmTypes.SymbolsYolo, {usesModel: true, label: 'Symbols (YOLO)', description: '', default: false,
    requires: [AlgorithmGroups.StaffLines, AlgorithmGroups.Layout], produces: [AlgorithmGroups.Symbols]}],
  [AlgorithmTypes.LayoutDropCapitalYolo, {usesModel: true, label: 'Drop capitals (YOLO)', description: '', default: false,
    requires: [AlgorithmGroups.StaffLines], produces: [AlgorithmGroups.Layout]}],

  [AlgorithmTypes.TextCalamari, {usesModel: true, label: 'Calamari', description: 'Character recognition', default: false,
    requires: [AlgorithmGroups.Layout], produces: [AlgorithmGroups.Text]}],
  [AlgorithmTypes.TextNautilus, {usesModel: true, label: 'Nautilus', description: 'Character recognition', default: false,
    requires: [AlgorithmGroups.Layout], produces: [AlgorithmGroups.Text]}],
  [AlgorithmTypes.TextGuppy, {usesModel: true, label: 'Guppy', description: 'Character recognition', default: true,
    requires: [AlgorithmGroups.Layout], produces: [AlgorithmGroups.Text]}],
  [AlgorithmTypes.TextLLM, {
    label: 'LLM',
    description: 'Page level text transcription using a vision large language model (Chandra 2, runs locally on the server). ' +
      'The whole page is transcribed at once and the recognized text lines are assigned to the text regions afterwards.',
    default: false,
    requires: [AlgorithmGroups.Layout], produces: [AlgorithmGroups.Text]
  }],

  [AlgorithmTypes.SyllablesFromTextTorch, {
    usesModel: true,
    label: 'Syllables from text',
    description: 'This algorithm tries to apply the syllables of the text automatically to the correct neume by using the output of an automatic text recognition.',
    default: true,
    requires: [AlgorithmGroups.Text, AlgorithmGroups.Symbols], produces: [AlgorithmGroups.Syllables],
  }],
  [AlgorithmTypes.SyllablesFromText, {
      label: 'Syllables from text',
      description: 'This algorithm tries to apply the syllables of the text automatically to the correct neume by using the output of an automatic text recognition.',
      default: false,
      requires: [AlgorithmGroups.Text, AlgorithmGroups.Symbols], produces: [AlgorithmGroups.Syllables],
    }],
    [AlgorithmTypes.SyllablesInOrder, {
      label: 'Syllables in order',
      description: 'This algorithm applies the syllables one after the other to each neume in a line. This algorithm is most useful if the original document suits this rule.',
      default: false,
      requires: [AlgorithmGroups.Text, AlgorithmGroups.Symbols], produces: [AlgorithmGroups.Syllables],
    }],

    [AlgorithmTypes.TextDocuments, {
      label: 'Document matching',
      description: 'Matches the recognized text of the documents (chants) against a lyrics database and corrects it. ' +
        'Requires the text recognition to be finished.',
      default: true,
      requires: [AlgorithmGroups.Layout, AlgorithmGroups.Text], produces: [AlgorithmGroups.Documents],
    }],
    [AlgorithmTypes.Postprocessing, {
      label: 'Postprocessing',
      description: 'Postprocessing of the recognized symbols based on the assigned syllables.',
      default: true,
      requires: [AlgorithmGroups.Symbols, AlgorithmGroups.Syllables], produces: [AlgorithmGroups.Postprocessing],
    }],

    [AlgorithmTypes.LayoutConnectedComponentsSelection, {label: 'Connected components', description: ''}],

    [AlgorithmTypes.End2EndSwin, {
      usesModel: true,
      label: 'End-to-end (Swin)',
      description: 'Experimental: transcribes symbols, lyrics and syllable assignments of each staff and its lyric line ' +
        'in one step using a Swin transformer. Symbol positions are predicted by models trained with this version; ' +
        'older models place them evenly and they may need manual correction. Requires a model trained for this book.',
      default: true,
      requires: [AlgorithmGroups.StaffLines, AlgorithmGroups.Layout],
      produces: [AlgorithmGroups.Symbols, AlgorithmGroups.Text, AlgorithmGroups.Syllables],
    }],
    [AlgorithmTypes.End2EndConvNeXt, {
      usesModel: true,
      label: 'End-to-end (ConvNeXt)',
      description: 'Experimental: transcribes symbols, lyrics and syllable assignments of each staff and its lyric line ' +
        'in one step using a ConvNeXt encoder with a transformer decoder. Symbol positions are predicted by the network. ' +
        'Requires a model trained for this book.',
      default: true,
      requires: [AlgorithmGroups.StaffLines, AlgorithmGroups.Layout],
      produces: [AlgorithmGroups.Symbols, AlgorithmGroups.Text, AlgorithmGroups.Syllables],
    }],

    // Book wide tasks that are no pipeline step: they are in no algorithm group and can
    // therefore never end up in a workflow, but they do appear in the task overviews and
    // would be shown by their raw operation name without a label here.
    [AlgorithmTypes.ReapplyPositionInStaff, {label: 'Reapply position in staff', description: ''}],
    [AlgorithmTypes.DocumentsExport, {label: 'Document export', description: ''}],
  ]
);

// The algorithm a training operation trains. Mirrors TRAIN_OPERATIONS on the server
// (restapi/operationworker/workerresources.py) and gives a training operation the label
// and description of its algorithm.
export const algorithmForTrainOperation = new Map<AlgorithmTypes, AlgorithmTypes>(
  [
    [AlgorithmTypes.Train_Symbols, AlgorithmTypes.SymbolsPCTorch],
    [AlgorithmTypes.Train_End2End, AlgorithmTypes.End2EndSwin],
    [AlgorithmTypes.Train_End2End_ConvNeXt, AlgorithmTypes.End2EndConvNeXt],
  ]
);

// Training operations that train alternative architectures of the same step: the training
// view of any of them offers all of them in one architecture selector instead of one page
// per architecture. The first entry is the recommended one. Operations without an entry
// (every other training) are shown without a selector.
const end2endTrainOperations = [AlgorithmTypes.Train_End2End_ConvNeXt, AlgorithmTypes.Train_End2End];
export const trainOperationVariants = new Map<AlgorithmTypes, AlgorithmTypes[]>(
  [
    [AlgorithmTypes.Train_End2End, end2endTrainOperations],
    [AlgorithmTypes.Train_End2End_ConvNeXt, end2endTrainOperations],
  ]
);

export const labelForAlgorithmGroup = new Map<AlgorithmGroups, string>(
  [
    [AlgorithmGroups.Preprocessing, 'Preprocessing'],
    [AlgorithmGroups.StaffLines, 'Staff lines'],
    [AlgorithmGroups.StaffLinesCorrection, 'Staff line correction'],
    [AlgorithmGroups.Layout, 'Layout'],
    [AlgorithmGroups.Symbols, 'Symbols'],
    [AlgorithmGroups.Tools, 'Tools'],
    [AlgorithmGroups.Text, 'Text'],
    [AlgorithmGroups.Documents, 'Document'],
    [AlgorithmGroups.Syllables, 'Syllables'],
    [AlgorithmGroups.End2End, 'End-to-end transcription'],
    [AlgorithmGroups.Postprocessing, 'Postprocessing']


  ]
);

export const algorithmGroupTypesMapping = new Map<AlgorithmGroups, AlgorithmTypes[]>(
  [
    [AlgorithmGroups.Preprocessing, [AlgorithmTypes.Preprocessing]],
    [AlgorithmGroups.StaffLines, [AlgorithmTypes.StaffLinePCTorch]], // deactivated: AlgorithmTypes.StaffLinesPC
    [AlgorithmGroups.StaffLinesCorrection, [AlgorithmTypes.StaffLinesCorrection]],
    [AlgorithmGroups.Layout, [AlgorithmTypes.LayoutSimpleLyrics, AlgorithmTypes.LayoutComplexStandard]],
    // deactivated: SymbolsPC, SymbolsSQ2SQNautilus — not registered in omr/steps/step.py on
    // the server, so predicting with them fails; offering them here only produces 500s
    [AlgorithmGroups.Symbols, [AlgorithmTypes.SymbolsPCTorch, AlgorithmTypes.SymbolsSQ2SQGuppy]],
    [AlgorithmGroups.Text, [AlgorithmTypes.TextGuppy, AlgorithmTypes.TextLLM]], // deactivated: TextCalamari, TextNautilus (see above)
    [AlgorithmGroups.Syllables, [AlgorithmTypes.SyllablesFromTextTorch, AlgorithmTypes.SyllablesInOrder] ], // deactivated: AlgorithmTypes.SyllablesFromText,
    [AlgorithmGroups.Documents, [AlgorithmTypes.TextDocuments]],
    [AlgorithmGroups.End2End, [AlgorithmTypes.End2EndSwin, AlgorithmTypes.End2EndConvNeXt]],
    [AlgorithmGroups.Tools, [AlgorithmTypes.LayoutConnectedComponentsSelection]],
    [AlgorithmGroups.Postprocessing, [AlgorithmTypes.Postprocessing]],
    [AlgorithmGroups.Search, [AlgorithmTypes.SymbolPatternMatcher]]
  ]
);
export const algorithmTypesGroupMapping = new Map<AlgorithmTypes, AlgorithmGroups>(
  [
    [AlgorithmTypes.Preprocessing, AlgorithmGroups.Preprocessing],
    [AlgorithmTypes.StaffLinesPC, AlgorithmGroups.StaffLines],
    [AlgorithmTypes.StaffLinePCTorch, AlgorithmGroups.StaffLines],
    [AlgorithmTypes.StaffLinesCorrection, AlgorithmGroups.StaffLinesCorrection],
    [AlgorithmTypes.LayoutSimpleBoundingBoxes, AlgorithmGroups.Layout],
    [AlgorithmTypes.LayoutSimpleLyrics, AlgorithmGroups.Layout],
    [AlgorithmTypes.LayoutComplexStandard, AlgorithmGroups.Layout],
    [AlgorithmTypes.SymbolsPC, AlgorithmGroups.Symbols],
    [AlgorithmTypes.SymbolsPCTorch, AlgorithmGroups.Symbols],
    [AlgorithmTypes.SymbolsSQ2SQNautilus, AlgorithmGroups.Symbols],
    [AlgorithmTypes.SymbolsSQ2SQGuppy, AlgorithmGroups.Symbols],

    [AlgorithmTypes.TextCalamari, AlgorithmGroups.Text],
    [AlgorithmTypes.TextNautilus, AlgorithmGroups.Text],
    [AlgorithmTypes.TextGuppy, AlgorithmGroups.Text],
    [AlgorithmTypes.TextLLM, AlgorithmGroups.Text],

    [AlgorithmTypes.SyllablesFromText, AlgorithmGroups.Syllables],
    [AlgorithmTypes.SyllablesFromTextTorch, AlgorithmGroups.Syllables],
    [AlgorithmTypes.SyllablesInOrder, AlgorithmGroups.Syllables],
    [AlgorithmTypes.TextDocuments, AlgorithmGroups.Documents],
    [AlgorithmTypes.Postprocessing, AlgorithmGroups.Postprocessing],
    [AlgorithmTypes.End2EndSwin, AlgorithmGroups.End2End],
    [AlgorithmTypes.End2EndConvNeXt, AlgorithmGroups.End2End],
    [AlgorithmTypes.LayoutConnectedComponentsSelection, AlgorithmGroups.Tools],
  ]
);

// The pipeline stages offered in the one-click workflow configurator, in
// canonical order (also the order of the default workflow).
export const oneClickPipelineGroups: AlgorithmGroups[] = [
  AlgorithmGroups.Preprocessing,
  AlgorithmGroups.StaffLines,
  // post processing of the detected staves, hence directly after them and before
  // everything that builds on their position
  AlgorithmGroups.StaffLinesCorrection,
  AlgorithmGroups.Layout,
  AlgorithmGroups.Symbols,
  AlgorithmGroups.Text,
  AlgorithmGroups.Syllables,
];

// Special stages that can be added to a workflow but are not part of the
// default pipeline.
export const optionalPipelineGroups: AlgorithmGroups[] = [
  AlgorithmGroups.Documents,
  AlgorithmGroups.Postprocessing,
  AlgorithmGroups.End2End,
];

export function stageInfoFor(t: AlgorithmTypes): {requires: AlgorithmGroups[], produces: AlgorithmGroups[]} {
  const meta = metaForAlgorithmType.get(t);
  if (meta && meta.produces) {
    return {requires: meta.requires || [], produces: meta.produces};
  }
  const group = algorithmTypesGroupMapping.get(t);
  return {requires: [], produces: group !== undefined ? [group] : []};
}

export class AlgorithmPredictorParams {
  // general
  modelId: string = undefined;

  // preprocessing
  automaticLd = true;
  avgLd = 10;
  deskew = true;

  // layout
  dropCapitals = true;
  documentStarts = true;
  documentStartsDropCapitalMinHeight = 0.5;

  // staff line correction; maxShift is a multiple of the staff line distance of the stave
  staffLineCorrectionMaxShift = 0.5;
  staffLineCorrectionMoveSymbols = true;

  // connected components
  initialLine: string = undefined;

  documentId: string = undefined;
  documentText: string = undefined;

  // text detection
  useDictionaryCorrection = false;

  // llm based text transcription; api keys are configured on the server
  // via environment variables, never sent from the client
  llmProvider = 'chandra';
  llmModel = '';

  patterns: number[][] = [];
}

export class AlgorithmRequest {
  store_to_pcgts = false;
  params = new AlgorithmPredictorParams();
  pcgts: any = undefined;
  selection: PageSelection = {
    count: PageCount.Unprocessed,
    pages: [],
    selected_pages_range_as_regex: '',
  };
  // 'cpu' or 'gpu'; null lets the server pick the algorithm's default
  worker_resource: string = null;
}

export interface WorkerResourceInfo {
  allowed: boolean;
  default: boolean;
  n_workers: number;
  n_free: number;
  // slots taken out of service because their worker process could not be killed
  n_quarantined?: number;
  n_tasks_queued: number;
}

export interface WorkerResourcesResponse {
  operation: string;
  resources: {cpu: WorkerResourceInfo, gpu: WorkerResourceInfo};
  // absent on older servers; when alive is false no task can be started at all
  scheduler?: {alive: boolean, n_quarantined: number};
}

export interface TrainParamsResponse {
  operation: string;
  n_epoch_default: number;
  // null = the user may train for an arbitrary number of epochs
  n_epoch_max: number|null;
}
