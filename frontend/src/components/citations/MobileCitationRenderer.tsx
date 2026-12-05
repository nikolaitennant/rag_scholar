import React from 'react';
import { Citation } from '../../types';
import { groupCitations } from './groupCitations';
import { MobileCitationGroup } from './MobileCitationGroup';

interface MobileCitationRendererProps {
  content: string;
  citations: Citation[];
  messageIndex: number;
}

export const MobileCitationRenderer: React.FC<MobileCitationRendererProps> = ({
  content,
  citations,
  messageIndex
}) => {

  // Process content and render citations inline
  const renderContentWithCitations = React.useMemo(() => {
    const { processedText, citationGroups } = groupCitations(content, citations);
    if (!citationGroups.length) return [processedText];

    // Build the final content with citation components
    const parts: Array<string | React.ReactNode> = [];
    let lastIndex = 0;

    citationGroups.forEach((group, groupIndex) => {
      // Check if the text after the citation starts with punctuation
      const textAfterCitation = processedText.slice(group.endIndex);
      const punctuationMatch = textAfterCitation.match(/^([.!?,:;])/);

      if (punctuationMatch) {
        // Move the punctuation to be attached to the last word before citation
        const punctuation = punctuationMatch[1];

        // Add text before citation WITH the punctuation moved to end
        if (group.startIndex > lastIndex) {
          let textPart = processedText.slice(lastIndex, group.startIndex);
          // Remove any trailing whitespace and add punctuation directly
          textPart = textPart.trimEnd() + punctuation;
          parts.push(textPart);
        } else {
          // No text before, just add the punctuation
          parts.push(punctuation);
        }

        // Add a space before the citation
        parts.push(' ');

        // Add citation group after the punctuation and space
        parts.push(
          <MobileCitationGroup
            key={`mobile-citation-group-${messageIndex}-${groupIndex}`}
            citations={group.citations}
            citationNumbers={group.citationNumbers}
            messageIndex={messageIndex}
            maxVisible={1}
          />
        );

        // Add paragraph break after citation
        parts.push(<br key={`br-after-citation-${messageIndex}-${groupIndex}`} />);
        parts.push(<br key={`br-after-citation-double-${messageIndex}-${groupIndex}`} />);

        // Update lastIndex to skip the punctuation we already processed
        lastIndex = group.endIndex + punctuation.length;
      } else {
        // No punctuation after citation, normal flow
        if (group.startIndex > lastIndex) {
          const textPart = processedText.slice(lastIndex, group.startIndex);
          parts.push(textPart);
        }

        parts.push(
          <MobileCitationGroup
            key={`mobile-citation-group-${messageIndex}-${groupIndex}`}
            citations={group.citations}
            citationNumbers={group.citationNumbers}
            messageIndex={messageIndex}
            maxVisible={1}
          />
        );

        // Add paragraph break after citation
        parts.push(<br key={`br-after-citation-${messageIndex}-${groupIndex}`} />);
        parts.push(<br key={`br-after-citation-double-${messageIndex}-${groupIndex}`} />);

        lastIndex = group.endIndex;
      }
    });

    // Add remaining text
    if (lastIndex < processedText.length) {
      const remainingText = processedText.slice(lastIndex);
      parts.push(remainingText);
    }

    return parts;
  }, [content, citations, messageIndex]);

  // Render with basic markdown support but without interfering with citations
  const renderMarkdown = (text: string) => {
    // Handle basic formatting inline without line breaks
    const processedText = text
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.*?)\*/g, '<em>$1</em>')
      .replace(/`(.*?)`/g, '<code>$1</code>');

    return (
      <span dangerouslySetInnerHTML={{ __html: processedText }} />
    );
  };

  return (
    <div className="mobile-citation-content">
      {renderContentWithCitations.map((part: string | React.ReactNode, index: number) => {
        if (typeof part === 'string') {
          return (
            <span key={index} className="inline">
              {renderMarkdown(part)}
            </span>
          );
        }
        return <span key={index} className="inline">{part}</span>;
      })}
    </div>
  );
};