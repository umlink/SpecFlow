// xmind-generator 1.0.1 ships extensionless declaration re-exports, which do not
// resolve under NodeNext. Describe only the public builders used by this module.
declare module 'xmind-generator' {
  interface TopicBuilder {
    children(topics: readonly TopicBuilder[]): this;
    labels(labels: readonly string[]): this;
  }
  interface RootTopicBuilder extends TopicBuilder {
    sheetTitle(title: string): this;
  }
  interface WorkbookBuilder {
    archive(): Promise<ArrayBuffer>;
  }
  export function RootTopic(title: string): RootTopicBuilder;
  export function Topic(title: string): TopicBuilder;
  export function Workbook(root: RootTopicBuilder | readonly RootTopicBuilder[]): WorkbookBuilder;
}
