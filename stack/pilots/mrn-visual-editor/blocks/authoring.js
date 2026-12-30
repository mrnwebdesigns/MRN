/* global wp */
( function ( wp ) {
	'use strict';

	const { data, domReady } = wp;
	const layouts = new Set( window.mrnVisualExpandedBlocks );
	const store = () => data.select( 'core/block-editor' );
	const selected = () => store().getSelectedBlockClientId();
	let pending;

	// Ask ACF to move its mounted form, retaining TinyMCE, repeater and media
	// state. Only activate the button for the client that requested editing.
	function expand( client ) {
		pending?.();
		if ( ! client || selected() !== client || ! layouts.has( store().getBlockName( client ) ) ) {
			return;
		}
		const prefix = 'acf-block_' + client + '[';
		const selector = '[name^="' + CSS.escape( prefix ) + '"]';
		const observer = new MutationObserver( ready );
		const timeout = setTimeout( stop, 15000 );
		function stop() {
			observer.disconnect();
			clearTimeout( timeout );
			document.removeEventListener( 'keydown', cancel, true );
			pending = null;
		}
		function cancel( event ) {
			if ( event.key === 'Escape' ) {
				stop();
			}
		}
		function ready() {
			if ( client !== selected() || document.querySelector( '.acf-block-form-modal' ) ) {
				stop();
				return;
			}
			const panel = document.querySelector( '.block-editor-block-inspector ' + selector )?.closest( '.block-editor-block-inspector' );
			const button = panel?.querySelector( '.acf-blocks-open-expanded-editor-btn' );
			if ( button && ! button.disabled ) {
				stop();
				button.click();
			}
		}
		pending = stop;
		document.addEventListener( 'keydown', cancel, true );
		observer.observe( document.body, { childList: true, subtree: true } );
		data.dispatch( 'core/interface' ).enableComplementaryArea( 'core', 'edit-post/block' );
		ready();
	}

	// Opening an existing page or revisiting a block must never interrupt
	// inline editing. Watch for a single newly inserted, empty section.
	domReady( () => {
		let last = selected();
		const seen = new Set( store().getBlockOrder() );
		data.subscribe( () => {
			const client = selected();
			if ( last === client ) {
				return;
			}
			last = client;
			pending?.();
			if ( ! client || seen.has( client ) ) {
				return;
			}
			seen.add( client );
			const editor = store();
			if ( ! layouts.has( editor.getBlockName( client ) ) || ! editor.wasBlockJustInserted( client ) ) {
				return;
			}
			const values = editor.getBlockAttributes( client )?.data || {};
			if ( Object.keys( values ).every( ( key ) => key === 'presentation' || key === '_presentation' ) ) {
				queueMicrotask( () => expand( client ) );
			}
		}, 'core/block-editor' );
	} );

	const bound = new WeakSet();
	function bind() {
		const doc = document.querySelector( 'iframe[name="editor-canvas"]' )?.contentDocument;
		if ( ! doc || bound.has( doc ) ) {
			return;
		}
		bound.add( doc );
		doc.addEventListener( 'click', ( event ) => {
			const client = event.target.closest?.( '[data-mrn-expand]' )?.closest( '[data-block]' )?.dataset.block;
			if ( client ) {
				event.preventDefault();
				event.stopPropagation();
				data.dispatch( 'core/block-editor' ).selectBlock( client );
				expand( client );
			}
		}, true );
	}
	document.addEventListener( 'load', ( event ) => {
		if ( event.target.name === 'editor-canvas' ) {
			bind();
		}
	}, true );
	domReady( bind );
} )( wp );
