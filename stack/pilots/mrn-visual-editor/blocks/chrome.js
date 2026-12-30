/* global wp */
( function ( wp, path ) {
	'use strict';

	if ( ! path || new URL( path, location.href ).origin !== location.origin ) {
		return;
	}

	const { createElement, useEffect, useState } = wp.element;
	const { __ } = wp.i18n;
	const canvas = 'iframe[name="editor-canvas"]';
	const allowed = new Set( 'header footer nav div section aside ul ol li a span strong em i b small address p h1 h2 h3 h4 h5 h6 br button img svg path'.split( ' ' ) );

	// Create fresh nodes. Never adopt preview markup, scripts, form controls, links or listeners.
	function copy( node, doc ) {
		if ( node.nodeType === Node.TEXT_NODE ) {
			return doc.createTextNode( node.data );
		}
		const tag = node.localName;
		if ( ! allowed.has( tag ) || node.hidden || node.matches( '.mrn-mega-panel,.mrn-simple-panel,.sub-menu,.header-search' ) ) {
			return null;
		}
		const svg = tag === 'svg' || tag === 'path';
		const el = svg ? doc.createElementNS( 'http://www.w3.org/2000/svg', tag ) : doc.createElement( tag );
		if ( tag === 'img' ) {
			const src = node.getAttribute( 'src' );
			if ( ! src ) {
				return null;
			}
			const url = new URL( src, location.origin );
			if ( url.origin !== location.origin || ! /^https?:$/.test( url.protocol ) ) {
				return null;
			}
			el.alt = '';
			el.src = url.href;
		}
		if ( tag === 'button' ) {
			el.type = 'button';
			el.tabIndex = -1;
		}
		if ( node.id === 'cssmenu' || node.id === 'primary-menu' ) {
			el.id = node.id;
		}
		const attrs = svg ? [ 'class', 'width', 'height', 'viewBox', 'd', 'stroke-width' ] : [ 'class', 'width', 'height' ];
		for ( const key of attrs ) {
			if ( node.hasAttribute( key ) ) {
				el.setAttribute( key, node.getAttribute( key ) );
			}
		}
		if ( svg ) {
			for ( const key of [ 'fill', 'stroke' ] ) {
				if ( /^(none|currentColor|#[a-f\d]{3,8})$/i.test( node.getAttribute( key ) ) ) {
					el.setAttribute( key, node.getAttribute( key ) );
				}
			}
		} else {
			el.style.backgroundColor = node.style.backgroundColor;
			el.style.color = node.style.color;
		}
		for ( const child of node.childNodes ) {
			const clean = copy( child, doc );
			if ( clean ) {
				el.append( clean );
			}
		}
		return el;
	}

	async function getFrame() {
		const response = await fetch( path, { mode: 'same-origin', credentials: 'same-origin', redirect: 'error' } );
		if ( ! response.ok || ! response.headers.get( 'Content-Type' )?.includes( 'text/html' ) ) {
			return [];
		}
		// A template's contents stay inert. No subresources load during parsing.
		const source = document.createElement( 'template' );
		source.innerHTML = await response.text();
		const pieces = [];
		for ( const tag of [ 'header', 'footer' ] ) {
			const part = source.content.querySelector( tag + '.site-' + tag );
			if ( ! part || part.closest( 'main,article' ) ) {
				continue;
			}
			const wrapper = document.createElement( 'div' );
			wrapper.className = 'mrn-visual-chrome mrn-visual-chrome--' + tag;
			wrapper.inert = true;
			wrapper.setAttribute( 'aria-hidden', 'true' );
			wrapper.contentEditable = 'false';
			const content = copy( part, document );
			if ( content ) {
				wrapper.append( content );
				pieces.push( wrapper );
			}
		}
		return pieces;
	}

	// Reuse the same snapshot on device changes and while toggling the frame.
	const snapshot = getFrame().catch( () => [] );

	function ContextMenu() {
		const [ visible, setVisible ] = useState( true );
		useEffect( () => {
			if ( ! visible ) {
				return;
			}
			let disposed = false;
			let observer;
			let mounted = [];
			function attach( frame ) {
				const doc = frame?.contentDocument;
				if ( ! doc || ! frame.matches( canvas ) ) {
					return;
				}
				observer?.disconnect();
				function surround() {
					const list = doc.querySelector( '.is-root-container.wp-block-post-content' );
					if ( ! list ) {
						return;
					}
					observer?.disconnect();
					mounted.forEach( ( node ) => node.remove() );
					mounted = [];
					snapshot.then( ( parts ) => {
						if ( disposed || ! list.isConnected || frame.contentDocument !== doc || doc.querySelector( '.mrn-visual-chrome' ) ) {
							return;
						}
						for ( const part of parts ) {
							const node = doc.importNode( part, true );
							if ( part.classList.contains( 'mrn-visual-chrome--header' ) ) {
								list.before( node );
							} else {
								list.after( node );
							}
							mounted.push( node );
						}
					} );
				}
				observer = new MutationObserver( surround );
				observer.observe( doc, { childList: true, subtree: true } );
				surround();
			}
			const onLoad = ( event ) => {
				if ( event.target instanceof HTMLIFrameElement ) {
					attach( event.target );
				}
			};
			document.addEventListener( 'load', onLoad, true );
			attach( document.querySelector( canvas ) );
			return () => {
				disposed = true;
				observer?.disconnect();
				document.removeEventListener( 'load', onLoad, true );
				mounted.forEach( ( node ) => node.remove() );
			};
		}, [ visible ] );

		return createElement( wp.components.Fill, { name: 'mrn-visual-frame' },
			createElement( wp.components.ToggleControl, {
				label: __( 'Show header and footer', 'mrn-visual-editor' ),
				checked: visible, onChange: setVisible, __nextHasNoMarginBottom: true,
			} )
		);
	}

	wp.plugins.registerPlugin( 'mrn-visual-chrome', { render: ContextMenu, icon: 'welcome-view-site' } );
} )( wp, window.mrnVisualChromePath );
