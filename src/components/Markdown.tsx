import { memo } from 'react';
import ReactMarkdown, { type Components, type Options } from 'react-markdown';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import { splitBlocks } from '../lib/streamBlocks';

const SANITIZE_SCHEMA = {
  ...defaultSchema,
  tagNames: [
    'p', 'br', 'strong', 'em', 'code', 'pre', 'blockquote',
    'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
    'a', 'span', 'div', 'hr',
  ],
  attributes: {
    ...defaultSchema.attributes,
    a: [['href', /^(https?:\/\/|mailto:|tel:)/i], 'title'],
    code: ['className'],
    span: ['className'],
    div: ['className'],
  },
  protocols: { href: ['http', 'https', 'mailto', 'tel'] },
};

const REMARK = [remarkGfm];
const REHYPE: Options['rehypePlugins'] = [[rehypeSanitize, SANITIZE_SCHEMA]];

const Block = memo(function Block({ text, components }: { text: string; components?: Components }) {
  return <ReactMarkdown remarkPlugins={REMARK} rehypePlugins={REHYPE} components={components}>{text}</ReactMarkdown>;
});

export default function Markdown({ children, components }: { children: string; components?: Components }) {
  return splitBlocks(children).map((text, i) => <Block key={i} text={text} components={components} />);
}
