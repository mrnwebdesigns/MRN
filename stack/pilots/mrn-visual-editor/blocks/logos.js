/* global wp, acf, jQuery */
( function () {
	'use strict';

	const { __ } = wp.i18n;
	const item = '[data-mrn-logo-index]';
	const add = '[data-mrn-logo-add]';
	const control = item + ', ' + add;
	const section = '[data-block][data-type="acf/mrn-logos"]';
	const key = 'field_mrn_visual_logos_logo_items';
	const store = () => wp.data.select( 'core/block-editor' );
	const warn = () => wp.data.dispatch( 'core/notices' ).createWarningNotice(
		__( 'The logos have changed. Select this section again, or use Edit Logos.', 'mrn-visual-editor' ),
		{ type: 'snackbar' }
	);
	let request = 0;

	function imageField( row ) {
		const el = row.querySelector( '.acf-field[data-key="' + key + '_image"]' );
		return el && acf.getField( jQuery( el ) );
	}

	// ACF moves its form between portals. Resolve the current panel and compare
	// every image reference, including rows omitted from the rendered wall.
	function resolve( target ) {
		if ( ! window.acf || store().getSelectedBlockClientId() !== target.client ||
			store().getBlockName( target.client ) !== 'acf/mrn-logos' ) {
			return null;
		}
		const name = 'acf-block_' + target.client;
		const input = document.querySelector( '[name^="' + CSS.escape( name + '[' ) + '"]' );
		const panel = input?.closest( '.acf-block-panel' );
		const node = panel?.querySelector( '.acf-field[data-key="' + key + '"]' );
		if ( ! node ) {
			return null;
		}
		const field = acf.getField( jQuery( node ) );
		const rows = field.$rows().get();
		const ids = rows.map( ( row ) => Number( imageField( row )?.$input().val() || 0 ) ).join();
		// A new block can have one empty minimum row before its first save.
		if ( ids !== target.ids && ! ( ! target.ids && ids === '0' ) ) {
			return null;
		}
		return { field, rows, snapshot: JSON.stringify( acf.serialize( field.$el, name ) ) };
	}

	function commit( field, image ) {
		field.render();
		// New cloned inputs may not yet have ACF's native change listener. The
		// original repeater input stays mounted and serializes the entire panel.
		const input = field.$input()[ 0 ] || image.$input()[ 0 ];
		input.dispatchEvent( new Event( 'change', { bubbles: true } ) );
	}

	function pick( target, form ) {
		if ( ! acf.newMediaPopup ) {
			return warn();
		}
		const adding = target.index === null;
		if ( adding ) {
			target.index = form.rows.findIndex( ( row ) => ! Number( imageField( row ).$input().val() ) );
			if ( target.index < 0 && ! form.field.validateAdd() ) {
				return;
			}
		}
		if ( target.index >= form.rows.length ) {
			return warn();
		}
		acf.newMediaPopup( {
			mode: 'select', type: 'image', multiple: false,
			field: key + '_image', library: 'all', allowedTypes: 'image',
			title: adding ? __( 'Add logo', 'mrn-visual-editor' ) : __( 'Replace logo', 'mrn-visual-editor' ),
			select( attachment ) {
				const fresh = resolve( target );
				if ( ! fresh || target.ticket !== request || fresh.snapshot !== form.snapshot ) {
					return warn();
				}
				// Create a row only after a successful choice. Cancel leaves no blank row.
				const row = target.index < 0 ? fresh.field.add()?.[ 0 ] : fresh.rows[ target.index ];
				const image = row && imageField( row );
				if ( ! image ) {
					return warn();
				}
				image.render( attachment );
				commit( fresh.field, image );
			},
		} );
	}

	function move( target, form, destination, keyboard ) {
		const from = form.rows[ target.index ];
		const to = form.rows[ destination ];
		if ( ! from || ! to || from === to ) {
			return warn();
		}
		// Move the original native row with its label and nested links intact.
		if ( target.index < destination ) {
			to.after( from );
		} else {
			to.before( from );
		}
		commit( form.field, imageField( from ) );
		if ( keyboard ) {
			const doc = target.doc;
			const until = performance.now() + 4000;
			const restore = () => {
				if ( request !== target.ticket || store().getSelectedBlockClientId() !== target.client ) {
					return;
				}
				const block = doc.querySelector( '[data-block="' + CSS.escape( target.client ) + '"]' );
				const next = block?.querySelector( '[data-mrn-logo-index="' + destination + '"]' );
				if ( next && ! target.el.isConnected ) {
					next.focus( { preventScroll: true } );
				} else if ( performance.now() < until ) {
					setTimeout( restore, 100 );
				}
			};
			restore();
		}
	}

	function capture( el ) {
		const block = el?.closest( section );
		const button = block?.querySelector( add );
		if ( ! button ) {
			return null;
		}
		return {
			client: block.dataset.block, ids: button.dataset.mrnLogoAdd,
			index: el.matches( add ) ? null : Number( el.dataset.mrnLogoIndex ),
			el, doc: el.ownerDocument,
		};
	}

	async function act( target, destination, keyboard = false ) {
		target.ticket = ++request;
		wp.data.dispatch( 'core/block-editor' ).selectBlock( target.client );
		for ( let i = 0; i < 50; i++ ) {
			await new Promise( ( resolveDelay ) => setTimeout( resolveDelay, 60 ) );
			if ( target.ticket !== request || store().getSelectedBlockClientId() !== target.client ) {
				return;
			}
			const form = resolve( target );
			if ( form ) {
				return destination === undefined ? pick( target, form ) : move( target, form, destination, keyboard );
			}
		}
		warn();
	}

	function activate( event ) {
		const target = capture( event.target.closest?.( control ) );
		if ( ! target ) {
			return;
		}
		const keydown = event.type === 'keydown';
		const direction = event.altKey && ( { ArrowLeft: -1, ArrowRight: 1 } )[ event.key ];
		if ( keydown && ! direction && ! [ 'Enter', ' ' ].includes( event.key ) ) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		if ( event.repeat ) {
			return;
		}
		if ( direction ) {
			const items = Array.from( target.el.closest( section ).querySelectorAll( item ) );
			const next = items[ items.indexOf( target.el ) + direction ];
			if ( next && target.index !== null ) {
				act( target, Number( next.dataset.mrnLogoIndex ), true );
			}
		} else {
			act( target );
		}
	}

	const mounted = new WeakSet();
	function bind() {
		const doc = document.querySelector( 'iframe[name="editor-canvas"]' )?.contentDocument;
		if ( ! doc || mounted.has( doc ) ) {
			return;
		}
		mounted.add( doc );
		let drag;
		let over;
		function clear() {
			over?.classList.remove( 'mrn-logo-drop' );
			over = null;
		}
		for ( const type of [ 'pointerdown', 'mousedown' ] ) {
			doc.addEventListener( type, ( e ) => {
				if ( e.target.closest?.( control ) ) {
					e.stopPropagation();
				}
			}, true );
		}
		doc.addEventListener( 'click', activate, true );
		doc.addEventListener( 'keydown', activate, true );
		doc.addEventListener( 'dragstart', ( e ) => {
			drag = capture( e.target.closest?.( item ) );
			if ( drag ) {
				e.stopPropagation();
				e.dataTransfer.effectAllowed = 'move';
				e.dataTransfer.setData( 'application/x-mrn-logo', String( drag.index ) );
			}
		}, true );
		for ( const type of [ 'dragover', 'drop' ] ) {
			doc.addEventListener( type, ( e ) => {
				if ( ! drag ) {
					return;
				}
				e.preventDefault();
				e.stopPropagation();
				clear();
				const to = capture( e.target.closest?.( item ) );
				if ( to && to.client === drag.client && to.ids === drag.ids && to.index !== drag.index ) {
					if ( type === 'drop' ) {
						act( drag, to.index );
					} else {
						e.dataTransfer.dropEffect = 'move';
						over = to.el;
						over.classList.add( 'mrn-logo-drop' );
					}
				}
				if ( type === 'drop' ) {
					drag = null;
				}
			}, true );
		}
		doc.addEventListener( 'dragend', () => {
			clear();
			drag = null;
		}, true );
	}
	document.addEventListener( 'load', ( event ) => {
		if ( event.target.name === 'editor-canvas' ) {
			bind();
		}
	}, true );
	wp.domReady( bind );
} )();
