import { renderMarkdown } from '../../shared/markdown.js';
import { cx } from './utils';

export function Markdown({ text, className }: { text: string; className?: string }) {
  return <div className={cx('markdown', className)} dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }} />;
}
