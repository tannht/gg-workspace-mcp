import type { slides_v1 } from 'googleapis';
import type { RegisteredTool } from './types.js';
import { textResult } from './utils.js';

export const slidesTools: RegisteredTool[] = [
  {
    definition: {
      name: 'create_presentation',
      description: 'Create a new Google Slides presentation.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Presentation title' },
        },
        required: ['title'],
      },
    },
    handler: async (args, services) => {
      const { title } = args as { title: string };
      const slides = await services.slides();
      const res = await slides.presentations.create({ requestBody: { title } });
      return textResult(
        `✅ Presentation created: https://docs.google.com/presentation/d/${res.data.presentationId}/edit\nPresentation ID: ${res.data.presentationId}`
      );
    },
  },
  {
    definition: {
      name: 'get_presentation',
      description: 'Get metadata, slide IDs, element IDs, and text content from a Google Slides presentation.',
      inputSchema: {
        type: 'object',
        properties: {
          presentation_id: { type: 'string', description: 'Google Slides presentation ID' },
        },
        required: ['presentation_id'],
      },
    },
    handler: async (args, services) => {
      const { presentation_id } = args as { presentation_id: string };
      const slides = await services.slides();
      const res = await slides.presentations.get({ presentationId: presentation_id });
      const pres = res.data;
      let text = `Title: ${pres.title}\nPresentation ID: ${presentation_id}\nSlides: ${pres.slides?.length || 0}\n`;
      pres.slides?.forEach((slide, i) => {
        const elementLines: string[] = [];
        slide.pageElements?.forEach((el) => {
          const texts: string[] = [];
          el.shape?.text?.textElements?.forEach((te) => {
            if (te.textRun?.content) texts.push(te.textRun.content.trim());
          });
          const joined = texts.filter(Boolean).join(' ');
          const placeholderType = el.shape?.placeholder?.type ? ` (${el.shape.placeholder.type})` : '';
          elementLines.push(`    - [${el.objectId}]${placeholderType}: ${joined || '(empty)'}`);
        });
        text += `\nSlide ${i + 1} [ID: ${slide.objectId}]:\n${elementLines.length ? elementLines.join('\n') : '    (no elements)'}\n`;
      });
      return textResult(text);
    },
  },
  {
    definition: {
      name: 'add_slide',
      description: 'Add a new slide to a Google Slides presentation.',
      inputSchema: {
        type: 'object',
        properties: {
          presentation_id: { type: 'string', description: 'Google Slides presentation ID' },
          layout: {
            type: 'string',
            default: 'BLANK',
            description: 'Predefined layout name (e.g. BLANK, TITLE, TITLE_AND_BODY, SECTION_HEADER)',
          },
          insertion_index: { type: 'number', description: 'Optional 0-based position to insert the slide' },
        },
        required: ['presentation_id'],
      },
    },
    handler: async (args, services) => {
      const { presentation_id, layout = 'BLANK', insertion_index } = args as {
        presentation_id: string;
        layout?: string;
        insertion_index?: number;
      };
      const slides = await services.slides();
      const pres = await slides.presentations.get({ presentationId: presentation_id });
      const layoutId = pres.data.layouts?.find(
        (l) =>
          l.layoutProperties?.name?.toUpperCase() === layout.toUpperCase() ||
          l.layoutProperties?.displayName?.toUpperCase() === layout.toUpperCase()
      )?.objectId;

      const createSlide: slides_v1.Schema$CreateSlideRequest = {};
      if (layoutId) createSlide.slideLayoutReference = { layoutId };
      if (insertion_index !== undefined) createSlide.insertionIndex = insertion_index;

      const res = await slides.presentations.batchUpdate({
        presentationId: presentation_id,
        requestBody: { requests: [{ createSlide }] },
      });
      const slideId = res.data.replies?.[0]?.createSlide?.objectId;
      return textResult(`✅ Slide added (ID: ${slideId || 'unknown'})`);
    },
  },
  {
    definition: {
      name: 'add_text_to_slide',
      description: 'Insert text into an existing shape/placeholder (via element_id) or create a new text box on a slide.',
      inputSchema: {
        type: 'object',
        properties: {
          presentation_id: { type: 'string', description: 'Google Slides presentation ID' },
          text: { type: 'string', description: 'Text content to insert' },
          slide_id: { type: 'string', description: 'Target slide objectId (required if element_id is omitted)' },
          element_id: { type: 'string', description: 'Existing shape/placeholder objectId to insert text into' },
          x: { type: 'number', default: 50, description: 'X position in points for new text box' },
          y: { type: 'number', default: 50, description: 'Y position in points for new text box' },
          width: { type: 'number', default: 600, description: 'Width in points for new text box' },
          height: { type: 'number', default: 100, description: 'Height in points for new text box' },
        },
        required: ['presentation_id', 'text'],
      },
    },
    handler: async (args, services) => {
      const {
        presentation_id,
        text,
        slide_id,
        element_id,
        x = 50,
        y = 50,
        width = 600,
        height = 100,
      } = args as {
        presentation_id: string;
        text: string;
        slide_id?: string;
        element_id?: string;
        x?: number;
        y?: number;
        width?: number;
        height?: number;
      };

      const slides = await services.slides();
      const requests: slides_v1.Schema$Request[] = [];
      let targetElementId = element_id;

      if (!targetElementId) {
        if (!slide_id) {
          throw new Error('Either element_id or slide_id must be provided.');
        }
        targetElementId = `textbox_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        requests.push({
          createShape: {
            objectId: targetElementId,
            shapeType: 'TEXT_BOX',
            elementProperties: {
              pageObjectId: slide_id,
              size: {
                width: { magnitude: width, unit: 'PT' },
                height: { magnitude: height, unit: 'PT' },
              },
              transform: {
                scaleX: 1,
                scaleY: 1,
                translateX: x,
                translateY: y,
                unit: 'PT',
              },
            },
          },
        });
      }

      requests.push({
        insertText: {
          objectId: targetElementId,
          insertionIndex: 0,
          text,
        },
      });

      await slides.presentations.batchUpdate({
        presentationId: presentation_id,
        requestBody: { requests },
      });
      return textResult(`✅ Text added to element ${targetElementId} in presentation ${presentation_id}`);
    },
  },
  {
    definition: {
      name: 'delete_slide',
      description: 'Delete a slide (or page element) from a Google Slides presentation by its object ID.',
      inputSchema: {
        type: 'object',
        properties: {
          presentation_id: { type: 'string', description: 'Google Slides presentation ID' },
          slide_id: { type: 'string', description: 'Slide objectId to delete' },
        },
        required: ['presentation_id', 'slide_id'],
      },
    },
    handler: async (args, services) => {
      const { presentation_id, slide_id } = args as { presentation_id: string; slide_id: string };
      const slides = await services.slides();
      await slides.presentations.batchUpdate({
        presentationId: presentation_id,
        requestBody: { requests: [{ deleteObject: { objectId: slide_id } }] },
      });
      return textResult(`✅ Deleted slide ${slide_id} from presentation ${presentation_id}`);
    },
  },
];
