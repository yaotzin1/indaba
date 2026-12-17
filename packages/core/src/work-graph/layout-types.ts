/** The radial picture of a work graph (specs/work-graph-web/api-surface.md). Types only. */

export type WorkNodeUnit = 'commits' | 'features' | 'files';

export interface WorkLayoutOptions {
  /** The id of an inner-ring node to open. */
  readonly open?: string;
  /** The id of a node to centre; it overrides `open`. */
  readonly focus?: string;
  /** Default 400, at least 8. */
  readonly maxNodes?: number;
  /** Files drawn under a resting feature. Default 3. */
  readonly filesPerFeature?: number;
}

export interface WorkLayoutNode {
  /** `project`, `feature:<name>`, `file:<path>`, `group:<name>`, `more:files:<parent>` or `more:features:<parent>`. */
  readonly id: string;
  readonly kind: 'project' | 'feature' | 'file' | 'group' | 'more';
  readonly label: string;
  /** From -500 to 500, the project at 0,0. */
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly count: number;
  readonly unit: WorkNodeUnit;
  readonly guessed: boolean;
  readonly parent?: string;
}

export interface WorkLayoutLink {
  readonly from: string;
  readonly to: string;
  readonly weight: number;
  readonly kind: 'primary' | 'secondary' | 'cochange';
}

export interface WorkLayout {
  readonly nodes: readonly WorkLayoutNode[];
  readonly links: readonly WorkLayoutLink[];
  /** What is not drawn as a `feature` or `file` node. */
  readonly folded: { readonly features: number; readonly files: number; readonly shared: number };
}
