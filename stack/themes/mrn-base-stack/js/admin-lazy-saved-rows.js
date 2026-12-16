/* global acf, mrnLazySavedRows */
( function( $ ) {
	'use strict';
	if ( typeof acf === 'undefined' || typeof mrnLazySavedRows === 'undefined' ) {
		return;
	}

	var config = mrnLazySavedRows, stubs = [], queue = [], active = 0, pending = 0, frame = 0, settled = false;
	var cache = {}, prefetching = null, LIMIT = 2, BATCH = 3;
	// While a save in place runs, stored positions are changing: hold section
	// requests, and ignore any answer to a request sent before it.
	var holding = false, blocked = false, generation = 0, tokens = {};

	// Tag deferred rows before other editor scripts index the builder.
	Object.keys( config.rows || {} ).forEach( function( key ) {
		var deferred = config.rows[ key ];
		document.querySelectorAll( '.acf-field[data-key="' + key + '"] > .acf-input > .acf-flexible-content > .values > .layout' ).forEach( function( row ) {
			var match = ( row.getAttribute( 'data-id' ) || '' ).match( /^row-(\d+)$/ );
			if ( ! match || ! deferred[ match[ 1 ] ] ) {
				return;
			}
			row.classList.add( 'mrn-lazy-row' );
			row.setAttribute( 'data-mrn-lazy-field', key );
			row.setAttribute( 'data-mrn-lazy-index', match[ 1 ] );
			if ( deferred[ match[ 1 ] ].title ) {
				row.setAttribute( 'data-mrn-section-title', deferred[ match[ 1 ] ].title );
			}
			stubs.push( row );
		} );
	} );
	if ( ! stubs.length ) {
		return;
	}
	// Each builder posts a token of the stored rows its unopened rows point at.
	var form = document.getElementById( 'post' );
	Object.keys( config.state || {} ).forEach( function( key ) {
		if ( ! form ) {
			return;
		}
		var input = document.createElement( 'input' );
		input.type = 'hidden';
		input.name = 'mrn_lazy_saved_rows_state[' + key + ']';
		input.value = config.state[ key ];
		form.appendChild( input );
		tokens[ key ] = input;
	} );

	function isStub( row ) {
		return row && row.classList.contains( 'mrn-lazy-row' );
	}
	function shown( row ) {
		return ! row.classList.contains( '-collapsed' ) && row.getClientRects().length > 0;
	}
	function setStatus( row, text, error ) {
		var node = row.querySelector( ':scope > .mrn-lazy-row-status' );
		if ( ! text ) {
			if ( node ) {
				node.remove();
			}
			return;
		}
		if ( ! node ) {
			node = document.createElement( 'p' );
			node.className = 'mrn-lazy-row-status';
			node.setAttribute( 'role', 'status' );
			row.querySelector( ':scope > .acf-fc-layout-actions-wrap' ).after( node );
		}
		node.classList.toggle( '-error', Boolean( error ) );
		node.textContent = text;
	}
	function settle( row, loaded ) {
		var callbacks = row.mrnLazyCallbacks || [];
		row.mrnLazyCallbacks = [];
		row.mrnLazyState = loaded ? 'loaded' : '';
		row.removeAttribute( 'aria-busy' );
		pending--;
		if ( loaded ) {
			callbacks.forEach( function( callback ) {
				callback( row );
			} );
		}
	}
	function fail( row, message ) {
		setStatus( row, message || config.failed, true );
		settle( row, false );
	}
	function insert( row, html, index ) {
		var key = row.getAttribute( 'data-mrn-lazy-field' ), id = row.getAttribute( 'data-id' );
		if ( id !== 'row-' + index ) {
			// A duplicated row, or one whose stored position changed in a save in
			// place: use ACF's own renaming rules for this row's id.
			html = html.split( key + '][row-' + index + ']' ).join( key + '][' + id + ']' ).split( key + '-row-' + index ).join( key + '-' + id );
		}
		var $loaded = $( $.parseHTML( html, document, true ) ).filter( '.layout' );
		if ( $loaded.length !== 1 || $loaded.attr( 'data-layout' ) !== row.getAttribute( 'data-layout' ) ) {
			fail( row );
			return;
		}
		var $row = $( row );
		// Keep this row's own inputs and handle: they carry any rename, disable or order change.
		$row.children().not( 'input[type="hidden"], .acf-fc-layout-actions-wrap, .mrn-section-return' ).remove();
		$row.children( '.acf-fc-layout-actions-wrap' ).after( $loaded.children().not( 'input[type="hidden"], .acf-fc-layout-actions-wrap' ) );
		row.classList.remove( 'mrn-lazy-row' );
		row.classList.add( 'mrn-lazy-loaded' );
		stubs = stubs.filter( function( item ) {
			return item !== row;
		} );
		// Initialise as a closed row, then open it natively: the Stack's startup
		// adapter then enhances only the controls that are actually shown, exactly
		// as when a server-rendered collapsed row is opened.
		var open = ! row.classList.contains( '-collapsed' ), owner = acf.getField( $row.closest( '.acf-field-flexible-content' ) );
		row.classList.add( '-collapsed' );
		acf.doAction( 'append', $row );
		if ( open && owner && typeof owner.openLayout === 'function' ) {
			owner.openLayout( $row );
		} else if ( open ) {
			row.classList.remove( '-collapsed' );
		}
		settle( row, true );
		row.dispatchEvent( new CustomEvent( 'mrn:section-loaded', { bubbles: true } ) );
	}
	function rowId( row ) {
		return row.getAttribute( 'data-mrn-lazy-field' ) + ':' + row.getAttribute( 'data-mrn-lazy-index' );
	}
	function request( rows ) {
		var sent = generation;
		return $.ajax( {
			url: acf.get( 'ajaxurl' ),
			type: 'POST',
			dataType: 'json',
			timeout: 60000,
			data: {
				action: 'mrn_base_stack_saved_rows',
				post_id: config.postId,
				mrn_nonce: config.nonce,
				rows: JSON.stringify( rows.map( function( row ) {
					return { field: row.getAttribute( 'data-mrn-lazy-field' ), index: row.getAttribute( 'data-mrn-lazy-index' ), layout: row.getAttribute( 'data-layout' ) };
				} ) )
			}
		} ).then( function( response ) {
			if ( sent !== generation ) {
				return { stale: true };
			}
			if ( response && response.success && response.data && response.data.rows ) {
				Object.keys( response.data.rows ).forEach( function( id ) {
					cache[ id ] = response.data.rows[ id ];
					cache[ id ].index = id.split( ':' ).pop();
				} );
			}
			return response;
		} );
	}
	// Insert a requested row from the cache, or report why it is unavailable.
	function deliver( row, message ) {
		var entry = cache[ rowId( row ) ];
		delete cache[ rowId( row ) ];
		if ( ! row.isConnected ) {
			settle( row, false );
		} else if ( blocked ) {
			fail( row, config.reload );
		} else if ( entry && typeof entry.html === 'string' ) {
			insert( row, entry.html, entry.index );
		} else {
			fail( row, ( entry && entry.error ) || message );
		}
	}
	function pump() {
		while ( ! holding && active < LIMIT && queue.length ) {
			fetchRow( queue.shift() );
		}
	}
	function fetchRow( row ) {
		active++;
		row.mrnLazyState = 'loading';
		request( [ row ] ).done( function( response ) {
			if ( response && response.stale ) {
				// Sent before a save in place moved the stored rows: ask again after it.
				row.mrnLazyState = 'queued';
				queue.push( row );
				return;
			}
			deliver( row, response && response.data && response.data.message );
		} ).fail( function( xhr ) {
			var data = xhr && xhr.responseJSON && xhr.responseJSON.data;
			deliver( row, data && data.message );
		} ).always( function() {
			active--;
			pump();
		} );
	}
	function load( row, callback ) {
		if ( ! isStub( row ) ) {
			if ( callback ) {
				callback( row );
			}
			return;
		}
		row.mrnLazyCallbacks = row.mrnLazyCallbacks || [];
		if ( callback ) {
			row.mrnLazyCallbacks.push( callback );
		}
		if ( row.mrnLazyState === 'queued' || row.mrnLazyState === 'loading' ) {
			return;
		}
		row.mrnLazyState = 'queued';
		pending++;
		row.setAttribute( 'aria-busy', 'true' );
		if ( blocked ) {
			fail( row, config.reload );
			return;
		}
		if ( cache[ rowId( row ) ] ) {
			deliver( row );
			return;
		}
		setStatus( row, config.loading, false );
		if ( prefetching && prefetching.ids.indexOf( rowId( row ) ) !== -1 ) {
			// One request already carries this row; a second would compete with it.
			prefetching.waiting.push( row );
			return;
		}
		queue.push( row );
		pump();
	}
	// Fetch unopened rows in the background, a few per request, so the
	// builder field definition is built once per request rather than per row.
	function prefetch() {
		if ( holding || blocked || prefetching ) {
			return;
		}
		var rows = stubs.filter( function( row ) {
			return row.isConnected && ! row.mrnLazyState && ! cache[ rowId( row ) ];
		} ).slice( 0, BATCH );
		if ( ! rows.length ) {
			return;
		}
		prefetching = { ids: rows.map( rowId ), waiting: [] };
		request( rows ).always( function() {
			var waiting = prefetching.waiting;
			prefetching = null;
			waiting.forEach( function( row ) {
				if ( cache[ rowId( row ) ] ) {
					deliver( row );
				} else {
					queue.push( row );
					pump();
				}
			} );
			idle( prefetch );
		} );
	}
	function idle( callback ) {
		if ( window.requestIdleCallback ) {
			window.requestIdleCallback( callback, { timeout: 2000 } );
		} else {
			window.setTimeout( callback, 200 );
		}
	}
	function check() {
		frame = 0;
		stubs.forEach( function( row ) {
			if ( row.isConnected && ! row.mrnLazyState && shown( row ) ) {
				load( row );
			}
		} );
	}
	function schedule() {
		if ( settled && ! frame ) {
			frame = window.requestAnimationFrame( check );
		}
	}

	var model = typeof acf.getFieldType === 'function' ? acf.getFieldType( 'flexible_content' ) : null;
	var proto = model && model.prototype;
	if ( proto && ! proto.mrnLazySavedRows ) {
		proto.mrnLazySavedRows = true;
		var openLayout = proto.openLayout, closeLayout = proto.closeLayout, duplicateLayout = proto.duplicateLayout;
		proto.openLayout = function( $layout ) {
			var result = openLayout.apply( this, arguments );
			schedule();
			return result;
		};
		proto.closeLayout = function( $layout ) {
			if ( $layout && $layout.length === 1 && isStub( $layout[ 0 ] ) ) {
				// ACF re-renders the title from the row's inputs; an unopened row has none.
				$layout.addClass( '-collapsed' );
				acf.doAction( 'hide', $layout, 'collapse' );
				return;
			}
			return closeLayout.apply( this, arguments );
		};
		proto.duplicateLayout = function( $layout ) {
			var field = this, args = arguments;
			if ( $layout && $layout.length === 1 && isStub( $layout[ 0 ] ) ) {
				load( $layout[ 0 ], function() {
					duplicateLayout.apply( field, args );
				} );
				return false;
			}
			return duplicateLayout.apply( this, args );
		};
	}

	// Load a row when it becomes visible: opened, selected, or its panel shown.
	var poststuff = document.getElementById( 'poststuff' );
	if ( poststuff && window.MutationObserver ) {
		new MutationObserver( schedule ).observe( poststuff, { attributes: true, attributeFilter: [ 'class', 'style', 'hidden' ], subtree: true } );
	}
	acf.addAction( 'show', schedule );
	// Rows are briefly open while the editor starts; collapsing and section
	// selection run on ACF's load. Load only what is still shown after that.
	acf.addAction( 'load', function() {
		window.requestAnimationFrame( function() {
			window.requestAnimationFrame( function() {
				settled = true;
				check();
				prefetch();
			} );
		} );
	}, 200 );

	function rowsOf( key ) {
		return Array.prototype.slice.call( document.querySelectorAll( '.acf-field[data-key="' + key + '"] > .acf-input > .acf-flexible-content > .values > .layout:not(.acf-clone)' ) );
	}
	// Tell the save which stored position an unopened row now holds, when its id no longer says so.
	function setPosition( row, key, position ) {
		var id = row.getAttribute( 'data-id' ), name = 'mrn_lazy_saved_rows_index[' + key + '][' + id + ']';
		var input = row.querySelector( ':scope > input.mrn-lazy-position' );
		row.setAttribute( 'data-mrn-lazy-index', String( position ) );
		if ( id === 'row-' + position ) {
			if ( input ) {
				input.remove();
			}
			return;
		}
		if ( ! input ) {
			input = document.createElement( 'input' );
			input.type = 'hidden';
			input.className = 'mrn-lazy-position';
			row.insertBefore( input, row.firstChild );
		}
		input.name = name;
		input.value = String( position );
	}
	document.addEventListener( 'mrn:save-in-place-start', function() {
		holding = true;
		generation++;
	} );
	// After a save in place the stored rows are in the editor's order.
	document.addEventListener( 'mrn:saved-in-place', function( event ) {
		var builders = ( event.detail && event.detail.builders ) || {};
		Object.keys( tokens ).forEach( function( key ) {
			var stored = builders[ key ], rows = rowsOf( key ), moved = {};
			if ( ! stored || ! Array.isArray( stored.layouts ) || rows.length !== stored.layouts.length || rows.some( function( row, position ) {
				return row.getAttribute( 'data-layout' ) !== stored.layouts[ position ];
			} ) ) {
				event.detail.reload = true;
				return;
			}
			rows.forEach( function( row, position ) {
				if ( ! isStub( row ) ) {
					return;
				}
				var before = key + ':' + row.getAttribute( 'data-mrn-lazy-index' );
				if ( cache[ before ] ) {
					moved[ key + ':' + position ] = cache[ before ];
					delete cache[ before ];
				}
				setPosition( row, key, position );
			} );
			Object.keys( moved ).forEach( function( id ) {
				cache[ id ] = moved[ id ];
			} );
			tokens[ key ].value = stored.token;
		} );
		holding = false;
		pump();
		prefetch();
	} );
	document.addEventListener( 'mrn:save-in-place-failed', function( event ) {
		holding = false;
		if ( event.detail && event.detail.uncertain ) {
			// The stored rows may have changed: unopened rows can no longer be loaded safely.
			blocked = true;
			queue.splice( 0 ).forEach( function( row ) {
				fail( row, config.reload );
			} );
			return;
		}
		pump();
		prefetch();
	} );

	acf.addFilter( 'validation_complete', function( result, $form ) {
		if ( pending && $form.attr( 'id' ) === 'post' ) {
			result.valid = false;
			result.errors = result.errors || [];
			result.errors.push( { input: '', message: config.pending } );
		}
		return result;
	} );
	// Capture submission before ACF/WordPress validation can save a half-inserted row.
	document.addEventListener( 'submit', function( event ) {
		if ( pending && event.target.id === 'post' ) {
			event.preventDefault();
			event.stopImmediatePropagation();
			acf.newNotice( { text: config.pending, type: 'warning', target: $( '#post' ) } );
		}
	}, true );
} )( jQuery );
