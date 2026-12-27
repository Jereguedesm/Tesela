import { Editor, Extension, textInputRule } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Heading from '@tiptap/extension-heading';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from 'tiptap-markdown';
import MarkdownIt from 'markdown-it';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { zipSync, unzipSync, strToU8, strFromU8, gunzipSync } from 'fflate';
import { forceSimulation, forceLink, forceManyBody, forceX, forceY, forceCollide } from 'd3-force';
window.ENLib = { Editor, Extension, textInputRule, gunzipSync, StarterKit, Heading, Placeholder, Markdown, MarkdownIt, Plugin, PluginKey, Decoration, DecorationSet,
  zipSync, unzipSync, strToU8, strFromU8, d3: { forceSimulation, forceLink, forceManyBody, forceX, forceY, forceCollide } };
