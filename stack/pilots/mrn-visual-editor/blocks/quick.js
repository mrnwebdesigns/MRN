/* global wp, acf, jQuery */
( function () {
	'use strict';

	const { __, sprintf } = wp.i18n;
	const selector = '[data-mrn-pick], [data-mrn-card]';
	const store = () => wp.data.select( 'core/block-editor' );
	const unavailable = () => wp.data.dispatch( 'core/notices' ).createWarningNotice(
		__( 'This section changed. Select it again or use the Edit Block pencil.', 'mrn-visual-editor' ),
		{ type: 'snackbar' }
	);

	// ACF moves the selected form between the inspector and a hidden container.
	function fields( target ) {
		const { client, slug, index } = target;
		if ( store().getBlockName( client ) !== 'acf/mrn-' + slug || ! window.acf ) {
			return null;
		}
		const prefix = 'acf-block_' + client + '[';
		const input = document.querySelector( '[name^="' + CSS.escape( prefix ) + '"]' );
		let scope = input?.closest( '.acf-block-panel' );
		const field = ( name ) => {
			const node = scope?.querySelector( '[data-key="field_mrn_visual_' + slug + '_' + name + '"]' );
			return node && acf.getField( jQuery( node ) );
		};
		if ( slug === 'cards' ) {
			if ( ! Number.isInteger( index ) || index < 0 || index >= target.count ) {
				return null;
			}
			const rows = field( 'card_items' )?.$rows();
			scope = rows?.get( index );
			if ( ! scope || rows.length !== target.count || ( target.row && target.row !== scope.dataset.id ) ) {
				return null;
			}
			target.row = scope.dataset.id;
		}
		if ( ! scope ) {
			return null;
		}
		return { image: field( 'image' ), title: field( 'title' ), description: field( 'description' ) };
	}

	function pick( target, image ) {
		if ( ! image || ! acf.newMediaPopup ) {
			return unavailable();
		}
		acf.newMediaPopup( {
			mode: 'select', type: 'image', multiple: false,
			field: image.get( 'key' ), library: image.get( 'library' ), allowedTypes: image.get( 'mime_types' ),
			select( attachment ) {
				const fresh = fields( target )?.image;
				if ( ! fresh ) {
					return unavailable();
				}
				fresh.render( attachment );
				fresh.$input()[ 0 ].dispatchEvent( new Event( 'change', { bubbles: true } ) );
			},
		} );
	}

	function node( tag, text ) {
		const el = document.createElement( tag );
		if ( text ) {
			el.textContent = text;
		}
		return el;
	}

	function editCard( target, current, anchor ) {
		const dialog = node( 'dialog' );
		const form = node( 'form' );
		const heading = node( 'h2', sprintf( __( 'Edit card %d', 'mrn-visual-editor' ), target.index + 1 ) );
		dialog.className = 'mrn-card-editor';
		dialog.setAttribute( 'aria-label', heading.textContent );
		form.append( heading );
		const title = node( 'input' );
		const description = node( 'textarea' );
		title.type = 'text';
		title.required = true;
		title.pattern = '.*\\S.*';
		title.value = current.title.$input().val();
		description.value = current.description.$input().val();
		description.rows = 4;
		const add = ( label, control ) => {
			const wrapper = node( 'label', label );
			wrapper.append( control );
			form.append( wrapper );
		};
		add( __( 'Card title', 'mrn-visual-editor' ), title );
		add( __( 'Description', 'mrn-visual-editor' ), description );
		const actions = node( 'div' );
		const apply = node( 'button', __( 'Apply changes', 'mrn-visual-editor' ) );
		const cancel = node( 'button', __( 'Cancel', 'mrn-visual-editor' ) );
		apply.className = 'button button-primary';
		cancel.className = 'button';
		cancel.type = 'button';
		cancel.onclick = () => dialog.close();
		actions.append( cancel, apply );
		form.append( actions );
		dialog.append( form );
		document.body.append( dialog );
		dialog.onclose = () => {
			dialog.remove();
			if ( anchor.isConnected ) {
				anchor.focus( { preventScroll: true } );
			}
		};
		form.onsubmit = ( event ) => {
			event.preventDefault();
			const fresh = fields( target );
			if ( ! fresh?.title || ! fresh.description ) {
				dialog.close();
				return unavailable();
			}
			const name = fresh.title.$input()[ 0 ];
			const body = fresh.description.$input()[ 0 ];
			name.value = title.value.trim();
			body.value = description.value;
			// ACF v3 serializes the entire panel when a native field changes.
			name.dispatchEvent( new Event( 'change', { bubbles: true } ) );
			dialog.close();
		};
		dialog.showModal();
		const bounds = anchor.getBoundingClientRect();
		const canvas = anchor.ownerDocument.defaultView.frameElement.getBoundingClientRect();
		const clamp = ( start, max ) => Math.max( 12, Math.min( start, max - 12 ) );
		dialog.style.left = clamp( canvas.left + bounds.left + ( bounds.width - dialog.offsetWidth ) / 2, innerWidth - dialog.offsetWidth ) + 'px';
		dialog.style.top = clamp( canvas.top + bounds.bottom - dialog.offsetHeight, innerHeight - dialog.offsetHeight ) + 'px';
		title.select();
	}

	let request = 0;
	let press;
	// Selecting an ACF block can replace its preview between pointerdown and
	// click. Keep the initial target only for a short tap on the same block.
	function remember( event ) {
		const anchor = event.target.closest?.( selector );
		press = anchor && event.button === 0 ? {
			anchor, x: event.clientX, y: event.clientY, time: event.timeStamp,
			client: anchor.closest( '[data-block]' )?.dataset.block,
		} : null;
	}
	async function activate( event ) {
		if ( event.type === 'keydown' && ( event.repeat || ! [ 'Enter', ' ' ].includes( event.key ) ) ) {
			return;
		}
		const block = event.target.closest?.( '[data-block][data-type^="acf/mrn-"]' );
		let anchor = event.target.closest?.( selector );
		if ( press && block && event.type === 'click' && press.client === block.dataset.block &&
			event.timeStamp - press.time < 1200 && Math.hypot( event.clientX - press.x, event.clientY - press.y ) < 8 ) {
			anchor = press.anchor;
		}
		press = null;
		if ( ! block || ! anchor ) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		const target = {
			client: block.dataset.block, slug: block.dataset.type.slice( 8 ),
			index: Number( anchor.dataset.mrnCard ), count: block.querySelectorAll( '.mrn-card-row__item' ).length,
		};
		const image = !! anchor.dataset.mrnPick;
		const ticket = ++request;
		wp.data.dispatch( 'core/block-editor' ).selectBlock( target.client );
		for ( let i = 0; i < 50; i++ ) {
			await new Promise( ( resolve ) => setTimeout( resolve, 60 ) );
			if ( ticket !== request || store().getSelectedBlockClientId() !== target.client ) {
				return;
			}
			const current = fields( target );
			if ( image && current?.image ) {
				return pick( target, current.image );
			}
			if ( ! image && current?.title && current.description ) {
				const live = block.querySelector( '[data-mrn-card="' + target.index + '"]:not([data-mrn-pick])' );
				return editCard( target, current, live || anchor );
			}
		}
		unavailable();
	}

	// Map the click to a paragraph or list item, including text inside emphasis
	// and links. The preview and TinyMCE have different wrapper elements.
	function textPosition( event, field ) {
		const doc = field.ownerDocument;
		const part = event.target.closest( 'li, p' );
		if ( ! part || ! field.contains( part ) ) {
			return null;
		}
		const tag = part.localName;
		const index = Array.from( field.querySelectorAll( tag ) ).indexOf( part );
		const point = doc.caretPositionFromPoint?.( event.clientX, event.clientY );
		const range = point ? null : doc.caretRangeFromPoint?.( event.clientX, event.clientY );
		const node = point?.offsetNode || range?.startContainer;
		let offset = 0;
		if ( node && part.contains( node ) ) {
			const before = doc.createRange();
			before.selectNodeContents( part );
			before.setEnd( node, point?.offset ?? range.startOffset );
			offset = before.toString().length;
		}
		return { tag, index, offset };
	}

	// A quick move to another field can unmount the editor before ACF's
	// debounced change handler runs. Flush only edits made in this popover.
	const pending = new WeakSet();
	function leaveText( event ) {
		++request;
		if ( event.target.closest?.( '.acf-inline-fields-popover' ) ) {
			return;
		}
		const editor = window.tinymce?.activeEditor;
		if ( ! pending.delete( editor ) ) {
			return;
		}
		const input = editor.getElement();
		if ( input?.isConnected && input.closest( '.acf-inline-fields-popover' ) ) {
			editor.save();
			// ACF delays writing changes to Gutenberg. Carry this one field
			// forward immediately so the next form sees the same value.
			const match = textField( input );
			if ( match && match.data[ match.key ] !== input.value ) {
				wp.data.dispatch( 'core/block-editor' ).updateBlockAttributes( match.client, {
					data: { ...match.data, [ match.key ]: input.value },
				} );
			}
		}
	}
	document.addEventListener( 'pointerdown', leaveText, true );

	function focusText( editor, position ) {
		editor.once( 'input change', () => pending.add( editor ) );
		editor.focus();
		if ( ! position ) {
			return;
		}
		const part = editor.getBody().querySelectorAll( position.tag )[ position.index ];
		if ( ! part ) {
			return;
		}
		let offset = position.offset;
		const walker = editor.getDoc().createTreeWalker( part, NodeFilter.SHOW_TEXT );
		while ( walker.nextNode() ) {
			const node = walker.currentNode;
			if ( offset <= node.length ) {
				editor.selection.setCursorLocation( node, offset );
				return;
			}
			offset -= node.length;
		}
		editor.selection.setCursorLocation( part, part.childNodes.length );
	}

	function textField( input ) {
		const match = /^acf-block_([\w-]+)\[(field_mrn_visual_\w+)\]$/.exec( input.name );
		if ( ! match || ! store().getBlockName( match[ 1 ] )?.startsWith( 'acf/mrn-' ) ) {
			return null;
		}
		const [ , client, fieldKey ] = match;
		const data = store().getBlockAttributes( client )?.data;
		// Saved blocks can use field names until ACF serializes the form.
		const name = input.closest( '.acf-field-wysiwyg' )?.dataset.name;
		const key = data?.[ fieldKey ] !== undefined ? fieldKey : name;
		return typeof data?.[ key ] === 'string' ? { client, key, data } : null;
	}

	// ACF recreates the whole form when moving between inline fields. Its
	// cached HTML can predate the previous edit. Use the current block values
	// before ACF initializes TinyMCE and serializes the sibling fields again.
	function restoreText( panel ) {
		panel[ 0 ]?.querySelectorAll( '.acf-field-wysiwyg[data-key^="field_mrn_visual_"] textarea.wp-editor-area' ).forEach( ( input ) => {
			const match = textField( input );
			if ( match ) {
				input.value = match.data[ match.key ];
			}
		} );
	}

	wp.domReady( () => window.acf?.addAction( 'remount', restoreText, 1 ) );

	// ACF mounts the field toolbar first, then moves its own form into a
	// popover. Reuse that form so links, lists and formatting stay in ACF.
	function openField( event ) {
		const field = event.target.closest?.( '.mrn-ui__text[data-acf-inline-fields], .mrn-hero__text[data-acf-inline-fields], .mrn-visual-actions button[data-acf-inline-fields]' );
		const block = field?.closest( '[data-block][data-type^="acf/mrn-"]' );
		if ( ! block || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ) {
			return;
		}
		let info;
		try {
			info = JSON.parse( field.dataset.acfInlineFields )?.[ 0 ];
		} catch {
			return;
		}
		const action = field.matches( 'button.mrn-visual-add' );
		if ( ! info?.fieldName || ( ! action && ! [ 'body_text', 'content', 'list', 'intro' ].includes( info.fieldName ) ) ) {
			return;
		}
		const position = action ? null : textPosition( event, field );
		const uid = field.dataset.acfInlineFieldsUid;
		const ticket = ++request;
		const deadline = performance.now() + 3500;
		let opened = false;
		function ready() {
			if ( ticket !== request || performance.now() > deadline || ! block.isConnected ) {
				return;
			}
			const active = block.ownerDocument.activeElement;
			if ( active?.dataset?.acfInlineFieldsUid && active.dataset.acfInlineFieldsUid !== uid ) {
				return;
			}
			if ( ! opened ) {
				const buttons = document.querySelectorAll( '.acf-inline-editing-toolbar .acf-toolbar-button' );
				const button = buttons[ 0 ];
				if ( buttons.length === 1 && button.getAttribute( 'aria-label' ) === info.fieldLabel && ! button.disabled ) {
					opened = true;
					if ( button.getAttribute( 'aria-pressed' ) !== 'true' ) {
						button.click();
					}
					if ( action ) {
						return;
					}
				}
			} else {
				const wrap = document.querySelector( '.acf-inline-fields-popover .acf-field-wysiwyg[data-name="' + info.fieldName + '"]' );
				const input = wrap?.querySelector( 'textarea.wp-editor-area' );
				const editor = input?.name.startsWith( 'acf-block_' + block.dataset.block + '[' ) && window.tinymce?.get( input.id );
				if ( editor?.initialized && editor.iframeElement?.offsetHeight ) {
					focusText( editor, position );
					return;
				}
				if ( input?.offsetHeight && input.closest( '.html-active' ) ) {
					input.focus();
					return;
				}
			}
			requestAnimationFrame( ready );
		}
		requestAnimationFrame( ready );
	}

	const mounted = new WeakSet();
	function bind() {
		const doc = document.querySelector( 'iframe[name="editor-canvas"]' )?.contentDocument;
		if ( doc && ! mounted.has( doc ) ) {
			mounted.add( doc );
			doc.addEventListener( 'pointerdown', leaveText, true );
			doc.addEventListener( 'pointerdown', remember, true );
			doc.addEventListener( 'click', activate, true );
			doc.addEventListener( 'click', openField, true );
			doc.addEventListener( 'keydown', activate, true );
		}
	}
	document.addEventListener( 'load', ( event ) => {
		if ( event.target.name === 'editor-canvas' ) {
			bind();
		}
	}, true );
	wp.domReady( bind );
} )();
