/* global acf, wp, mrnSaveInPlace */
( function( $ ) {
	'use strict';
	var config = window.mrnSaveInPlace, form = document.getElementById( 'post' );
	if ( ! config || ! form || ! window.fetch || ! window.FormData ) {
		return;
	}

	var saving = false, leaving = false, folded = false, edits = 0, guarded = false, toast = null, timer = 0;

	// Count edits so a change made while a save is running keeps the page marked as changed.
	[ 'input', 'change' ].forEach( function( type ) {
		form.addEventListener( type, function() {
			edits++;
		}, true );
	} );

	function field( selector ) {
		var node = form.querySelector( selector );
		return node ? node.value : null;
	}
	// Only a plain update of a published post saves in place. Anything that
	// changes how or when it is published goes through WordPress itself.
	function eligible( submitter ) {
		if ( ! submitter || submitter.id !== 'publish' || field( '#wp-preview' ) === 'dopreview' ) {
			return false;
		}
		if ( field( '#original_post_status' ) !== 'publish' || field( '#post_status' ) !== 'publish' ) {
			return false;
		}
		var view = form.querySelector( 'input[name="mrn_usb_update_and_view"]' );
		if ( view && view.value ) {
			return false;
		}
		var visibility = form.querySelector( 'input[name="visibility"]:checked' );
		if ( visibility && form.querySelector( '#hidden-post-visibility' ) && visibility.value !== field( '#hidden-post-visibility' ) ) {
			return false;
		}
		if ( form.querySelector( '#post_password' ) && form.querySelector( '#hidden-post-password' ) && field( '#post_password' ) !== field( '#hidden-post-password' ) ) {
			return false;
		}
		return ! [ 'mm', 'jj', 'aa', 'hh', 'mn' ].some( function( part ) {
			var shown = form.querySelector( '#' + part ), saved = form.querySelector( '#hidden_' + part );
			return shown && saved && shown.value !== saved.value;
		} );
	}

	function announce( text, type, actions ) {
		window.clearTimeout( timer );
		if ( ! toast ) {
			toast = document.createElement( 'div' );
			toast.className = 'mrn-save-in-place-toast';
			toast.setAttribute( 'role', 'status' );
			document.body.appendChild( toast );
		}
		toast.textContent = text;
		toast.classList.toggle( '-error', type === 'error' );
		( actions || [] ).forEach( function( action ) {
			var node = document.createElement( action.href ? 'a' : 'button' );
			node.className = 'button button-small';
			node.textContent = action.label;
			if ( action.href ) {
				node.href = action.href;
				node.target = '_blank';
				node.rel = 'noopener';
			} else {
				node.type = 'button';
				node.addEventListener( 'click', action.run );
			}
			toast.appendChild( node );
		} );
		toast.hidden = false;
		if ( type !== 'error' ) {
			timer = window.setTimeout( function() {
				toast.hidden = true;
			}, 5000 );
		}
		if ( wp.a11y && wp.a11y.speak && type !== 'progress' ) {
			wp.a11y.speak( text, type === 'error' ? 'assertive' : 'polite' );
		}
	}
	function hide() {
		if ( toast ) {
			toast.hidden = true;
		}
	}

	// ACF's validator for this form, when ACF validates it in the browser.
	function validator() {
		if ( typeof acf === 'undefined' || ! acf.validation || ! acf.validation.active || typeof acf.getBlockFormValidator !== 'function' ) {
			return null;
		}
		return acf.getBlockFormValidator( $( form ) );
	}

	// Undo what WordPress and ACF do to the form when it is about to leave the page.
	// keepErrors leaves ACF's validator showing the errors it is about to display.
	function unlock( keepErrors ) {
		if ( keepErrors ) {
			if ( typeof acf !== 'undefined' && typeof acf.unlockForm === 'function' ) {
				acf.unlockForm( $( form ) );
			}
		} else if ( typeof acf !== 'undefined' && acf.validation && typeof acf.validation.reset === 'function' ) {
			acf.validation.reset( $( form ) );
		}
		$( '#submitpost' ).find( ':submit, a.submitdelete, #post-preview' ).removeClass( 'disabled' ).prop( 'disabled', false );
		$( '#submitpost .spinner' ).removeClass( 'is-active' );
		if ( wp.autosave && wp.autosave.server && wp.autosave.server.resume ) {
			wp.autosave.server.resume();
		}
	}
	// The saved state is now what the editor shows.
	function markSaved() {
		$( '#_acf_changed' ).val( 0 );
		if ( window.tinymce ) {
			window.tinymce.editors.forEach( function( editor ) {
				editor.setDirty( false );
			} );
		}
		// Autosave compares against the content it saw at load; give it the saved content.
		var editor = window.tinymce && window.tinymce.get( 'content' );
		$( document ).trigger( 'tinymce-editor-init.autosave', [ editor || { id: 'content', save: function() {} } ] );
	}
	function stillChanged() {
		if ( typeof acf !== 'undefined' && acf.unload && acf.unload.startListening ) {
			acf.unload.startListening();
		}
	}
	// WordPress drops its leave-page warning when the form submits; keep one while the editor stays.
	function guard() {
		if ( guarded ) {
			return;
		}
		guarded = true;
		$( window ).on( 'beforeunload.mrn-save-in-place', function() {
			if ( ! leaving && ! saving && wp.autosave && wp.autosave.server && wp.autosave.server.postChanged() ) {
				return config.leave;
			}
		} );
	}
	function updateRevisions( count ) {
		var node = document.querySelector( '#submitpost .misc-pub-revisions b' );
		if ( node && typeof count === 'number' ) {
			node.textContent = String( count );
		}
	}
	function retryNative() {
		hide();
		leaving = true;
		var button = document.getElementById( 'publish' );
		if ( button ) {
			button.click();
		}
	}

	function succeeded( result, changedSince ) {
		var detail = { builders: result.builders || {}, reload: false };
		document.dispatchEvent( new CustomEvent( 'mrn:saved-in-place', { detail: detail } ) );
		if ( detail.reload || result.status !== 'publish' ) {
			// The editor no longer matches what was stored; show the stored page.
			leaving = true;
			window.location.assign( result.location );
			return;
		}
		unlock();
		guard();
		if ( changedSince ) {
			stillChanged();
		} else {
			markSaved();
		}
		updateRevisions( result.revisions );
		saving = false;
		announce( result.message, 'success', result.viewUrl ? [ { label: config.view, href: result.viewUrl } ] : [] );
	}
	// The values passed ACF's validation inside the save: what ACF does after its own request.
	function passed() {
		var check = validator();
		if ( ! check ) {
			return;
		}
		if ( check.has( 'notice' ) ) {
			check.get( 'notice' ).update( { type: 'success', text: acf.__( 'Validation successful' ), timeout: 1000 } );
		}
		acf.doAction( 'validation_success', $( form ), check );
	}
	// ACF refused the values and nothing was saved: show the errors the way ACF does.
	function invalid( errors ) {
		var check = validator();
		if ( ! check || ! errors.length ) {
			failed( config.failed, false );
			return;
		}
		document.dispatchEvent( new CustomEvent( 'mrn:save-in-place-failed', { detail: { uncertain: false } } ) );
		unlock( true );
		saving = false;
		hide();
		check.clearErrors();
		check.addErrors( errors );
		check.set( 'status', 'invalid' );
		acf.doAction( 'validation_failure', $( form ), check );
		check.showErrors();
		check.clearErrors();
		stillChanged();
		if ( wp.a11y && wp.a11y.speak && check.has( 'notice' ) ) {
			wp.a11y.speak( check.get( 'notice' ).$el.text(), 'assertive' );
		}
	}
	function failed( message, uncertain ) {
		document.dispatchEvent( new CustomEvent( 'mrn:save-in-place-failed', { detail: { uncertain: uncertain } } ) );
		unlock();
		stillChanged();
		saving = false;
		announce( message || config.failed, 'error', [
			uncertain ? { label: config.retry, run: function() {
				leaving = true;
				window.location.reload();
			} } : { label: config.retry, run: retryNative },
			{ label: config.dismiss, run: hide }
		] );
	}

	function save( submitter ) {
		saving = true;
		var started = edits, fold = folded;
		folded = false;
		if ( fold ) {
			// What ACF does around its own validation request, in the same order.
			acf.doAction( 'validation_begin', $( form ) );
			acf.doAction( 'submit', $( form ) );
		}
		if ( window.tinymce ) {
			window.tinymce.triggerSave();
		}
		// A row ACF is still animating out has left the editor, but its inputs
		// are still in the form until the animation ends: leave them out.
		form.querySelectorAll( '.acf-temp-remove, .acf-remove-element' ).forEach( function( node ) {
			node.querySelectorAll( 'input, select, textarea' ).forEach( function( input ) {
				input.disabled = true;
			} );
		} );
		var data;
		try {
			data = new FormData( form, submitter );
		} catch ( error ) {
			data = new FormData( form );
		}
		if ( submitter.name && ! data.has( submitter.name ) ) {
			data.append( submitter.name, submitter.value );
		}
		data.append( 'mrn_save_in_place', '1' );
		if ( fold ) {
			data.append( 'mrn_save_in_place_validate', '1' );
		}
		document.dispatchEvent( new CustomEvent( 'mrn:save-in-place-start' ) );
		announce( config.saving, 'progress' );

		var challenged = {};
		window.fetch( form.getAttribute( 'action' ) || 'post.php', {
			method: 'POST',
			body: data,
			credentials: 'same-origin',
			headers: { Accept: 'application/json' }
		} ).then( function( response ) {
			// Cloudflare answered with a security check: the request never reached WordPress.
			if ( response.headers.get( 'cf-mitigated' ) === 'challenge' ) {
				return challenged;
			}
			return response.json().then( function( json ) {
				return json;
			}, function() {
				return null;
			} );
		} ).then( function( json ) {
			if ( json === challenged ) {
				// Nothing was saved: save the usual way, which the browser can take through the check.
				document.dispatchEvent( new CustomEvent( 'mrn:save-in-place-failed', { detail: { uncertain: false } } ) );
				unlock();
				saving = false;
				retryNative();
			} else if ( json && json.success && json.data ) {
				if ( fold ) {
					passed();
				}
				succeeded( json.data, edits !== started );
			} else if ( json && json.data && json.data.code === 'invalid' ) {
				invalid( json.data.errors || [] );
			} else if ( json && json.data && json.data.code === 'stale' ) {
				// Refused before anything was written.
				failed( json.data.message, false );
			} else {
				failed( config.unknown, true );
			}
		}, function() {
			failed( config.unknown, true );
		} );
	}

	function bind() {
		// Bound on the form, so it runs before ACF's delegated submit handler. An
		// in-place save validates inside its own request: mark ACF's validator as
		// passed so ACF lets the submission through without a separate request.
		$( form ).on( 'submit.mrn-save-in-place', function( event ) {
			folded = false;
			if ( saving || leaving || event.isDefaultPrevented() || ! eligible( event.originalEvent && event.originalEvent.submitter ) ) {
				return;
			}
			var check = validator();
			if ( check && check.get( 'status' ) !== 'validating' ) {
				check.set( 'status', 'valid' );
				folded = true;
			}
		} );
		// Delegated after ACF's own submit handler, so every other handler has
		// let the submission through.
		$( document ).on( 'submit', 'form#post', function( event ) {
			if ( saving ) {
				event.preventDefault();
				return;
			}
			if ( event.isDefaultPrevented() ) {
				if ( folded ) {
					// Another handler stopped this submission; ACF validates the next one.
					folded = false;
					validator().set( 'status', '' );
				}
				return;
			}
			var submitter = event.originalEvent && event.originalEvent.submitter;
			if ( leaving || ! eligible( submitter ) ) {
				// A preview opens in another tab; anything else navigates this one.
				if ( field( '#wp-preview' ) !== 'dopreview' && ! form.getAttribute( 'target' ) ) {
					leaving = true;
				}
				return;
			}
			event.preventDefault();
			save( submitter );
		} );
	}
	if ( typeof acf !== 'undefined' && acf.addAction ) {
		acf.addAction( 'ready', bind, 99 );
	} else {
		$( bind );
	}
} )( jQuery );
