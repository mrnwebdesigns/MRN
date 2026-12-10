( function( $, acf, window ) {
	'use strict';

	if ( typeof acf === 'undefined' || typeof mrnBaseStackBuilderAdmin === 'undefined' ) {
		return;
	}

	var config = mrnBaseStackBuilderAdmin;

	function isUnsafeAcfEditorContext() {
		var body = document.body;

		if ( ! body ) {
			return false;
		}

		return body.classList.contains( 'block-editor-page' ) ||
			body.classList.contains( 'post-type-acf-field-group' ) ||
			body.classList.contains( 'post-type-acf-field' ) ||
			body.classList.contains( 'acf-admin-field-group' );
	}

	if ( isUnsafeAcfEditorContext() ) {
		return;
	}

	function getContentListTaxonomyMap() {
		if ( config.contentListTaxonomies && typeof config.contentListTaxonomies === 'object' ) {
			return config.contentListTaxonomies;
		}

		return {};
	}

	function getContentListDisplayModeMap() {
		if ( config.contentListDisplayModes && typeof config.contentListDisplayModes === 'object' ) {
			return config.contentListDisplayModes;
		}

		return {};
	}

	function getContentListDisplayStyleMap() {
		if ( config.contentListDisplayStyles && typeof config.contentListDisplayStyles === 'object' ) {
			return config.contentListDisplayStyles;
		}

		return {};
	}

	function getRowActionWrap( $row ) {
		var $target = $row.find( '.acf-fc-layout-controls, .acf-fc-layout-actions, .acf-fc-layout-controlls' ).first();

		if ( $target.length ) {
			return $target;
		}

		var $moreAction = $row.find( '[data-name="more-layout-actions"]' ).first();
		if ( $moreAction.length ) {
			return $moreAction.parent();
		}

		return $();
	}

	function ensureConversionActions( context ) {
		$( context || document ).find( '.layout' ).add( $( context || document ).filter( '.layout' ) ).not( '.acf-clone' ).filter( function() {
			var $row = $( this );
			var $flexField = $row.closest( '.acf-field-flexible-content' );

			return $row.find( '.acf-field[data-name="block"]' ).length > 0 &&
				$flexField.length &&
				$pageContentRowsFieldName( $flexField );
		} ).each( function() {
			var $row = $( this );
			var $wrap = getRowActionWrap( $row );

			if ( ! $wrap.length || $wrap.find( '.mrn-convert-reusable-block-action' ).length ) {
				return;
			}

			var $icon = $(
				'<a href="#" class="mrn-convert-reusable-block-action acf-js-tooltip" data-name="mrn-convert-reusable-block-action" title="' + config.actionTitle + '" aria-label="' + config.actionTitle + '">' +
					'<span class="dashicons dashicons-randomize" aria-hidden="true"></span>' +
				'</a>'
			);

			var $moreAction = $wrap.find( '[data-name="more-layout-actions"]' ).first();
			if ( $moreAction.length ) {
				$moreAction.before( $icon );
				return;
			}

			$wrap.append( $icon );
		} );
	}

	function $pageContentRowsFieldName( $flexField ) {
		return $flexField.attr( 'data-name' ) === 'page_content_rows';
	}

	function getReusableBlockEditUrl( blockId ) {
		var pattern = config.editBlockUrlPattern || '';

		if ( ! pattern || ! blockId ) {
			return '';
		}

		return pattern.replace( '__MRN_BLOCK_ID__', encodeURIComponent( blockId ) );
	}

	function updateReusableBlockEditLink( $row ) {
		var $field = $row.find( '.acf-field[data-name="block"]' ).first();
		var $input = $field.find( '> .acf-input' ).first();
		var blockId;
		var editUrl;
		var $linkWrap;
		var $link;

		if ( ! $field.length || ! $input.length ) {
			return;
		}

		blockId = getSelectedBlockId( $row );
		editUrl = getReusableBlockEditUrl( blockId );
		$linkWrap = $field.find( '.mrn-reusable-block-edit-link' ).first();

		if ( ! editUrl ) {
			$linkWrap.remove();
			return;
		}

		if ( ! $linkWrap.length ) {
			$linkWrap = $( '<p />' ).addClass( 'mrn-reusable-block-edit-link' );
			$link = $( '<a />' )
				.attr( {
					target: '_blank',
					rel: 'noopener',
					title: config.editBlockTitle || config.editBlockText || 'Edit selected reusable block'
				} )
				.append( $( '<span />' ).addClass( 'dashicons dashicons-edit' ).attr( 'aria-hidden', 'true' ) )
				.append( $( '<span />' ).addClass( 'mrn-reusable-block-edit-link__text' ) );
			$linkWrap.append( $link );
			$input.append( $linkWrap );
		} else {
			$link = $linkWrap.find( 'a' ).first();
		}

		$link
			.attr( 'href', editUrl )
			.attr( 'aria-label', config.editBlockTitle || config.editBlockText || 'Edit selected reusable block' );
		$link.find( '.mrn-reusable-block-edit-link__text' ).text( config.editBlockText || 'Edit selected reusable block' );
	}

	function ensureReusableBlockEditLinks( context ) {
		var $context = $( context || document );

		$context.find( '.layout[data-layout="reusable_block"]' ).add( $context.filter( '.layout[data-layout="reusable_block"]' ) ).not( '.acf-clone' ).each( function() {
			updateReusableBlockEditLink( $( this ) );
		} );
	}

	function bootBuilderAdminUi( context ) {
		ensureConversionActions( context );
		ensureReusableBlockEditLinks( context );
		syncContentListLinkToggle( context );
		scheduleContentListFilterSync( context );
	}

	function getContentListField( $row, name ) {
		return $row.find( '.acf-field[data-name="' + name + '"]' ).first();
	}

	function getContentListSelect( $field ) {
		if ( ! $field || ! $field.length ) {
			return $();
		}

		return $field.find( 'select' ).first();
	}

	function getContentListContentOnlyPostTypes() {
		if ( config.contentOnlyPostTypes && $.isArray( config.contentOnlyPostTypes ) ) {
			return config.contentOnlyPostTypes;
		}

		return [];
	}

	function syncContentListLinkToggle( context ) {
		var contentOnlyPostTypes = getContentListContentOnlyPostTypes();

		$( context || document ).filter( '.layout[data-layout="content_lists"]' ).add( $( context || document ).find( '.layout[data-layout="content_lists"]' ) ).not( '.acf-clone' ).each( function() {
			var $row = $( this );
			var $postTypeField = getContentListField( $row, 'list_post_type' );
			var $linkField = getContentListField( $row, 'link_items' );
			var postType = String( getContentListSelect( $postTypeField ).val() || '' );
			var linkSupport = config.contentListLinkSupport || {};
			var isContentOnly = contentOnlyPostTypes.indexOf( postType ) !== -1;
			var linksDisabled = Object.prototype.hasOwnProperty.call( linkSupport, postType ) ? ! linkSupport[ postType ] : contentOnlyPostTypes.indexOf( postType ) !== -1;
			var $checkbox = $linkField.find( 'input[type="checkbox"]' ).first();
			var sourceText = isContentOnly ? config.contentOnlySourceText : config.publicContentSourceText;
			var linkText = config.contentListLinksOffText;

			setContentListBehaviorNote( $postTypeField, getContentListSelect( $postTypeField ), 'mrn-content-list-source-note', sourceText );

			if ( ! $linkField.length || ! $checkbox.length ) {
				return;
			}

			$linkField
				.toggleClass( 'mrn-content-list-links-disabled', linksDisabled )
				.attr( 'aria-disabled', linksDisabled ? 'true' : 'false' );
			$checkbox.prop( 'disabled', linksDisabled );

			if ( linksDisabled ) {
				linkText = config.contentOnlyLinksDisabledText;
			} else if ( $checkbox.prop( 'checked' ) ) {
				linkText = isContentOnly ? config.contentOnlyLinksOnText : config.publicContentLinksOnText;
			}

			setContentListBehaviorNote( $linkField, $checkbox, 'mrn-content-list-link-note', linkText );
		} );
	}

	function setContentListBehaviorNote( $field, $control, className, text ) {
		if ( ! $field.length || ! $control.length || ! text ) {
			return;
		}

		var $note = $field.find( '.' + className ).first();
		if ( ! $note.length ) {
			$note = $( '<p />' ).addClass( 'description ' + className ).attr( 'role', 'note' ).appendTo( $field.find( '> .acf-input' ).first() );
		}
		$note.text( text );

		// ACF gives each original, cloned, and newly appended control its own ID.
		var controlId = $control.attr( 'id' );
		if ( controlId ) {
			var noteId = controlId + '-' + className;
			var descriptions = ( $control.attr( 'aria-describedby' ) || '' ).split( /\s+/ ).filter( function( id ) {
				return id && id.slice( -className.length ) !== className;
			} );
			$note.attr( 'id', noteId );
			if ( descriptions.indexOf( noteId ) === -1 ) {
				descriptions.push( noteId );
			}
			$control.attr( 'aria-describedby', descriptions.join( ' ' ) );
		}
	}

	function getObjectKeys( object ) {
		if ( ! object || typeof object !== 'object' ) {
			return [];
		}

		return Object.keys( object );
	}

	function getChoicesSignature( choices ) {
		return getObjectKeys( choices ).map( function( key ) {
			return key + ':' + String( choices[ key ] );
		} ).join( '|' );
	}

	function getCachedTermOptions( $select ) {
		var cached = $select.data( 'mrnTermOptions' );

		if ( cached ) {
			return cached;
		}

		cached = $select.find( 'option' ).map( function() {
			var $option = $( this );
			var value = String( $option.attr( 'value' ) || '' );

			return {
				value: value,
				label: String( $option.text() || '' ),
				taxonomy: value ? ( value.split( ':' )[0] || '' ) : ''
			};
		} ).get();

		$select.data( 'mrnTermOptions', cached );

		return cached;
	}

	function getSelectValueKey( $select ) {
		var value = $select.val();

		if ( $.isArray( value ) ) {
			return JSON.stringify( value );
		}

		return null === value || undefined === value ? '' : String( value );
	}

	function getSelectBaselineKey( $select ) {
		var selected;

		if ( $select.data( 'mrnChoicesSignature' ) ) {
			return getSelectValueKey( $select );
		}

		// Before the first rebuild, compare with the saved value the server
		// marked selected. A saved value outside the static choices renders no
		// selected option, and the browser then shows the first choice instead.
		selected = $select.find( 'option' ).filter( function() {
			return this.defaultSelected;
		} ).map( function() {
			return this.value;
		} ).get();

		if ( $select.prop( 'multiple' ) ) {
			return JSON.stringify( selected );
		}

		return selected.length ? String( selected[ selected.length - 1 ] ) : '';
	}

	function rebuildSelectOptions( $select, choices, selectedValue, options ) {
		var settings = $.extend(
			{
				allowBlank: false,
				blankLabel: ''
			},
			options || {}
		);
		var signature = getChoicesSignature( choices ) + '|blank:' + ( settings.allowBlank ? '1' : '0' ) + ':' + settings.blankLabel;
		var previousSignature = $select.data( 'mrnChoicesSignature' ) || '';
		var isMultiple = $select.prop( 'multiple' );
		var nextValue = selectedValue;
		var fragment;

		if ( previousSignature === signature ) {
			if ( isMultiple ) {
				nextValue = $.isArray( nextValue ) ? nextValue : ( nextValue ? [ nextValue ] : [] );
			}

			$select.val( nextValue );
			return false;
		}

		fragment = document.createDocumentFragment();

		if ( settings.allowBlank ) {
			fragment.appendChild( new window.Option( settings.blankLabel, '' ) );
		}

		$.each( choices, function( value, label ) {
			fragment.appendChild( new window.Option( String( label ), String( value ) ) );
		} );

		$select.empty().append( fragment );
		$select.data( 'mrnChoicesSignature', signature );

		if ( isMultiple ) {
			nextValue = $.isArray( nextValue ) ? nextValue : ( nextValue ? [ nextValue ] : [] );
		}

		$select.val( nextValue );
		return true;
	}

	function setContentListSyncState( $row, isSyncing ) {
		$row.toggleClass( 'mrn-content-list-is-syncing', !! isSyncing );
	}

	function setContentListLegacyPresentationState( $row, useRowSettings ) {
		var legacyFieldNames = [
			'show_featured_image',
			'show_publish_date',
			'show_excerpt',
			'excerpt_length',
			'show_read_more',
			'read_more_label'
		];

		$.each( legacyFieldNames, function( index, fieldName ) {
			var $field = getContentListField( $row, fieldName );

			if ( ! $field.length ) {
				return;
			}

			$field.toggleClass( 'mrn-content-list-legacy-field-disabled', ! useRowSettings );
			$field.attr( 'aria-disabled', useRowSettings ? 'false' : 'true' );
			$field.find( 'input, select, textarea, button, a' ).not( '[type="hidden"]' ).each( function() {
				var $control = $( this );
				var originalTabIndex = $control.data( 'mrnOriginalTabIndex' );

				if ( ! useRowSettings ) {
					if ( typeof originalTabIndex === 'undefined' ) {
						$control.data( 'mrnOriginalTabIndex', $control.attr( 'tabindex' ) );
					}

					$control.attr( 'tabindex', '-1' );
					return;
				}

				if ( typeof originalTabIndex !== 'undefined' ) {
					if ( false === originalTabIndex || null === originalTabIndex || '' === originalTabIndex ) {
						$control.removeAttr( 'tabindex' );
					} else {
						$control.attr( 'tabindex', originalTabIndex );
					}

					$control.removeData( 'mrnOriginalTabIndex' );
				} else {
					$control.removeAttr( 'tabindex' );
				}
			} );
		} );
	}

	function refreshContentListLegacyPresentationState( context ) {
		$( context || document ).filter( '.layout[data-layout="content_lists"]' ).add( $( context || document ).find( '.layout[data-layout="content_lists"]' ) ).not( '.acf-clone' ).each( function() {
			var $row = $( this );
			var $displayModeField = getContentListField( $row, 'display_mode' );
			var $displayModeSelect = getContentListSelect( $displayModeField );
			var displayMode = $displayModeSelect.val() || '';

			setContentListLegacyPresentationState( $row, '' === displayMode );
		} );
	}

	function updateSelectUi( $field, valueChanged ) {
		var $select = getContentListSelect( $field );

		if ( ! $field || ! $field.length || ! $select.length ) {
			return;
		}

		var fieldObject = ( typeof acf !== 'undefined' && typeof acf.getField === 'function' ) ? acf.getField( $field ) : null;
		var hasEnhancedUi = $select.hasClass( 'select2-hidden-accessible' ) || !! $select.next( '.select2' ).length || !! $select.closest( '.acf-input' ).find( '> .select2, .select2-container' ).length;

		if ( fieldObject && fieldObject.select2 && typeof fieldObject.select2.destroy === 'function' ) {
			fieldObject.select2.destroy();
			fieldObject.select2 = null;
		} else if ( hasEnhancedUi && typeof $select.select2 === 'function' && $select.data( 'select2' ) ) {
			$select.select2( 'destroy' );
		}

		if ( hasEnhancedUi ) {
			$select.removeClass( 'select2-hidden-accessible' );
			$select.removeAttr( 'data-select2-id' );
			$select.find( 'option' ).removeAttr( 'data-select2-id' );
			$select.next( '.select2' ).remove();
			$select.closest( '.acf-input' ).find( '> .select2, > .select2-container' ).remove();
		}

		if ( fieldObject && typeof acf !== 'undefined' && typeof acf.newSelect2 === 'function' && fieldObject.get && fieldObject.get( 'ui' ) ) {
			var ajaxAction = fieldObject.get( 'ajax_action' );

			if ( ! ajaxAction ) {
				ajaxAction = 'acf/fields/' + fieldObject.get( 'type' ) + '/query';
			}

			fieldObject.select2 = acf.newSelect2( $select, {
				field: fieldObject,
				ajax: fieldObject.get( 'ajax' ),
				multiple: fieldObject.get( 'multiple' ),
				placeholder: fieldObject.get( 'placeholder' ),
				allowNull: fieldObject.get( 'allow_null' ),
				tags: fieldObject.get( 'create_options' ),
				ajaxAction: ajaxAction
			} );
		}

		// Rebuilding the choices alone is not an edit. Announcing it would mark
		// the ACF form changed and make a no-change save copy a full revision.
		if ( valueChanged ) {
			$select.trigger( 'change' );
		}
	}

	function syncContentListFilters( context ) {
		$( context || document ).filter( '.layout[data-layout="content_lists"]' ).add( $( context || document ).find( '.layout[data-layout="content_lists"]' ) ).not( '.acf-clone' ).each( function() {
			var $row = $( this );
			var $postTypeField = getContentListField( $row, 'list_post_type' );
			var $taxonomyField = getContentListField( $row, 'filter_taxonomy' );
			var $termsField = getContentListField( $row, 'filter_terms' );
			var $displayModeField = getContentListField( $row, 'display_mode' );
			var $displayStyleField = getContentListField( $row, 'display_style' );
			var $postTypeSelect = getContentListSelect( $postTypeField );
			var $taxonomySelect = getContentListSelect( $taxonomyField );
			var $termsSelect = getContentListSelect( $termsField );
			var $displayModeSelect = getContentListSelect( $displayModeField );
			var $displayStyleSelect = getContentListSelect( $displayStyleField );
			var postType = $postTypeSelect.val() || '';
			var taxonomy = $taxonomySelect.val() || '';
			var taxonomyMap = getContentListTaxonomyMap();
			var displayModeMap = getContentListDisplayModeMap();
			var displayStyleMap = getContentListDisplayStyleMap();
			var allowedTaxonomies = taxonomyMap[ postType ] || {};
			var allowedDisplayModes = displayModeMap[ postType ] || {};
			var allowedDisplayStyles = displayStyleMap[ postType ] || {};
			var displayModeUiChanged = false;
			var displayStyleUiChanged = false;
			var taxonomyUiChanged = false;
			var termsUiChanged = false;

			$row.data( 'mrnSuppressContentListSync', true );

			// Keep saved categories intact when temporarily switching to an unsupported source.
			$.each( [ 'category_filter_source', 'category_filter_match', 'category_filter_term_slugs' ], function( index, fieldName ) {
				getContentListField( $row, fieldName ).toggle( Object.prototype.hasOwnProperty.call( allowedTaxonomies, 'category' ) );
			} );

			if ( $displayModeSelect.length ) {
				var displayModeBefore = getSelectBaselineKey( $displayModeSelect );
				var displayMode = $displayModeSelect.val() || '';

				if ( displayMode && ! Object.prototype.hasOwnProperty.call( allowedDisplayModes, displayMode ) ) {
					displayMode = '';
				}

				if ( ! displayMode ) {
					displayMode = '';
				}

				displayModeUiChanged = rebuildSelectOptions( $displayModeSelect, allowedDisplayModes, displayMode, {
					allowBlank: true,
					blankLabel: 'Use Row Settings'
				} );

				if ( displayModeUiChanged && getSelectValueKey( $displayModeSelect ) !== displayModeBefore ) {
					$displayModeSelect.trigger( 'change' );
				}
			}

			if ( $displayStyleSelect.length ) {
				var displayStyleBefore = getSelectBaselineKey( $displayStyleSelect );
				var displayStyle = $displayStyleSelect.val() || '';

				if ( displayStyle && ! Object.prototype.hasOwnProperty.call( allowedDisplayStyles, displayStyle ) ) {
					displayStyle = '';
				}

				displayStyleUiChanged = rebuildSelectOptions( $displayStyleSelect, allowedDisplayStyles, displayStyle, {
					allowBlank: true,
					blankLabel: 'Use Content Default'
				} );

				if ( displayStyleUiChanged && getSelectValueKey( $displayStyleSelect ) !== displayStyleBefore ) {
					$displayStyleSelect.trigger( 'change' );
				}
			}

			if ( $taxonomySelect.length ) {
				var taxonomyBefore = getSelectBaselineKey( $taxonomySelect );
				var hasTaxonomies = Object.keys( allowedTaxonomies ).length > 0;
				var $taxonomyNote = $taxonomyField.find( '.mrn-content-list-taxonomy-note' ).first();

				if ( ! hasTaxonomies && ! $taxonomyNote.length ) {
					$taxonomyNote = $( '<p />' ).addClass( 'description mrn-content-list-taxonomy-note' ).attr( 'role', 'note' ).appendTo( $taxonomyField.find( '> .acf-input' ).first() );
				}
				if ( hasTaxonomies ) {
					$taxonomyNote.remove();
				} else {
					$taxonomyNote.text( config.contentListNoTaxonomiesText || 'This content source has no eligible filter taxonomies. Choose No Filter or specific content.' );
				}

				if ( taxonomy && ! Object.prototype.hasOwnProperty.call( allowedTaxonomies, taxonomy ) ) {
					taxonomy = '';
				}

				if ( ! taxonomy ) {
					var firstTaxonomy = Object.keys( allowedTaxonomies )[0] || '';
					if ( firstTaxonomy ) {
						taxonomy = firstTaxonomy;
					}
				}

				taxonomyUiChanged = rebuildSelectOptions( $taxonomySelect, allowedTaxonomies, taxonomy, {
					allowBlank: true,
					blankLabel: hasTaxonomies ? 'Select' : 'No filter taxonomies'
				} );

				if ( taxonomyUiChanged ) {
					updateSelectUi( $taxonomyField, getSelectValueKey( $taxonomySelect ) !== taxonomyBefore );
				}
			}

			if ( $termsSelect.length ) {
				var termsBefore = getSelectBaselineKey( $termsSelect );
				var selectedTerms = $termsSelect.val();
				var availableTerms = getCachedTermOptions( $termsSelect );
				var allowedTerms = {};

				if ( ! $.isArray( selectedTerms ) ) {
					selectedTerms = selectedTerms ? [ selectedTerms ] : [];
				}

				$.each( availableTerms, function( index, option ) {
					if ( ! option.value || ! taxonomy || option.taxonomy === taxonomy ) {
						allowedTerms[ option.value ] = option.label;
					}
				} );

				selectedTerms = $.grep( selectedTerms, function( value ) {
					return ! taxonomy || ( value.split( ':' )[0] || '' ) === taxonomy;
				} );

				termsUiChanged = rebuildSelectOptions( $termsSelect, allowedTerms, selectedTerms );

				if ( termsUiChanged ) {
					updateSelectUi( $termsField, getSelectValueKey( $termsSelect ) !== termsBefore );
				}
			}

			setContentListLegacyPresentationState( $row, '' === ( $displayModeSelect.val() || '' ) );
			syncContentListLinkToggle( $row );
			$row.removeData( 'mrnSuppressContentListSync' );
			setContentListSyncState( $row, false );
		} );
	}

	function scheduleContentListFilterSync( context ) {
		$( context || document ).filter( '.layout[data-layout="content_lists"]' ).add( $( context || document ).find( '.layout[data-layout="content_lists"]' ) ).not( '.acf-clone' ).each( function() {
			var $row = $( this );
			var pendingTimer = $row.data( 'mrnContentListSyncTimer' );

			if ( pendingTimer ) {
				window.clearTimeout( pendingTimer );
			}

			setContentListSyncState( $row, true );

			pendingTimer = window.setTimeout( function() {
				$row.removeData( 'mrnContentListSyncTimer' );
				syncContentListFilters( $row );
			}, 16 );

			$row.data( 'mrnContentListSyncTimer', pendingTimer );
		} );
	}

	var initialBuilderBootstrapped = false;

	function getRows( $flexField ) {
		var $values = $flexField.find( '> .acf-input > .acf-flexible-content > .values, > .acf-input > .values' ).first();

		return $values.children( '.layout' ).not( '.acf-clone' );
	}

	function getRowIds( $flexField ) {
		return getRows( $flexField ).map( function() {
			return $( this ).attr( 'data-id' ) || '';
		} ).get();
	}

	function findNewRow( $flexField, originalIds, layoutName, $currentRow ) {
		var $rows = getRows( $flexField );
		var $newRow = $rows.filter( function() {
			var rowId = $( this ).attr( 'data-id' ) || '';
			return originalIds.indexOf( rowId ) === -1;
		} ).first();

		if ( $newRow.length ) {
			return $newRow;
		}

		if ( $currentRow && $currentRow.length ) {
			$newRow = $currentRow.prevAll( '.layout[data-layout="' + layoutName + '"]' ).first();
			if ( $newRow.length ) {
				return $newRow;
			}
		}

		return $rows.filter( '[data-layout="' + layoutName + '"]' ).last();
	}

	function showNotice( text, type ) {
		if ( typeof acf.newNotice === 'function' ) {
			acf.newNotice( {
				text: text,
				type: type || 'success',
				target: $( '.wrap' ).first(),
				location: 'prepend'
			} );
			return;
		}

		window.alert( text );
	}

	function confirmConversion( $button, onConfirm ) {
		if ( typeof acf.newPopup === 'function' ) {
			acf.newPopup( {
				confirmRemove: true,
				title: config.confirmTitle || 'Replace With Page-Specific Copy',
				text: config.confirmText,
				textConfirm: config.confirmButton,
				textCancel: config.cancelButton,
				openedBy: $button,
				width: '500px',
				confirm: onConfirm
			} );
			return;
		}

		if ( window.confirm( config.confirmText ) ) {
			onConfirm();
		}
	}

	function getSelectedBlockId( $row ) {
		var blockField = acf.getField( $row.find( '.acf-field[data-name="block"]' ).first() );
		var value = blockField && typeof blockField.val === 'function' ? blockField.val() : null;

		if ( $.isArray( value ) ) {
			value = value[0];
		}

		if ( value && ! isNaN( value ) ) {
			return parseInt( value, 10 );
		}

		var rawValue = $row.find( '.acf-field[data-name="block"] input[type="hidden"], .acf-field[data-name="block"] select' ).first().val();
		if ( rawValue && ! isNaN( rawValue ) ) {
			return parseInt( rawValue, 10 );
		}

		return 0;
	}

	function normalizeMediaValue( value ) {
		if ( value && typeof value === 'object' ) {
			if ( typeof value.ID !== 'undefined' ) {
				return value.ID;
			}

			if ( typeof value.id !== 'undefined' ) {
				return value.id;
			}
		}

		return value;
	}

	function getRepeaterRows( field ) {
		if ( field && typeof field.$rows === 'function' ) {
			return field.$rows();
		}

		return field.$el.find( '> .acf-input > .acf-repeater > .acf-table > .acf-tbody > .acf-row, > .acf-input > .acf-repeater > table > tbody > .acf-row' ).not( '.acf-clone' );
	}

	function setFieldValue( field, value ) {
		if ( ! field ) {
			return;
		}

		var type = field.get( 'type' );

		if ( type === 'repeater' ) {
			populateRepeater( field, value );
			return;
		}

		if ( type === 'image' || type === 'file' || type === 'gallery' ) {
			value = normalizeMediaValue( value );
		}

		if ( typeof field.val === 'function' ) {
			field.val( value );
			return;
		}

		var $input = field.$input();
		if ( ! $input.length ) {
			return;
		}

		if ( $input.is( ':checkbox' ) ) {
			$input.prop( 'checked', !! value ).trigger( 'change' );
			return;
		}

		$input.val( value ).trigger( 'change' );
	}

	function populateContainer( $container, values ) {
		$.each( values || {}, function( name, value ) {
			var $field = $container.find( '.acf-field[data-name="' + name + '"]' ).first();

			if ( ! $field.length ) {
				return;
			}

			setFieldValue( acf.getField( $field ), value );
		} );
	}

	function populateRepeater( field, rows ) {
		rows = $.isArray( rows ) ? rows : [];

		if ( ! rows.length ) {
			return;
		}

		var existingCount = getRepeaterRows( field ).length;

		while ( existingCount < rows.length && typeof field.add === 'function' ) {
			field.add();
			existingCount += 1;
		}

		getRepeaterRows( field ).each( function( index ) {
			if ( typeof rows[ index ] === 'undefined' ) {
				return false;
			}

			populateContainer( $( this ), rows[ index ] );
		} );
	}

	function removeRow( flexibleField, $row, $newRow ) {
		if ( flexibleField && typeof flexibleField.removeLayout === 'function' ) {
			flexibleField.removeLayout( $row );

			if ( flexibleField && typeof flexibleField.setActiveLayout === 'function' && $newRow && $newRow.length ) {
				flexibleField.setActiveLayout( $newRow );
			}

			return;
		}

		if ( typeof acf.remove === 'function' ) {
			acf.remove( {
				target: $row,
				endHeight: 0,
				complete: function() {
					if ( flexibleField && typeof flexibleField.$input === 'function' ) {
						flexibleField.$input().trigger( 'change' );
					}

					if ( flexibleField && typeof flexibleField.render === 'function' ) {
						flexibleField.render();
					}

					if ( flexibleField && typeof flexibleField.setActiveLayout === 'function' && $newRow && $newRow.length ) {
						flexibleField.setActiveLayout( $newRow );
					}
				}
			} );
			return;
		}

		$row.remove();
	}

	function convertRow( $row, payload ) {
		var $flexField = $row.closest( '.acf-field-flexible-content' );
		var flexibleField = acf.getField( $flexField );
		var originalIds = getRowIds( $flexField );

		if ( ! flexibleField || typeof flexibleField.add !== 'function' ) {
			showNotice( config.errorText, 'error' );
			return;
		}

		function completeConversion() {
			var $newRow = findNewRow( $flexField, originalIds, payload.layout, $row );

			if ( ! $newRow.length ) {
				showNotice( config.errorText, 'error' );
				return;
			}

			populateContainer( $newRow, payload.fields );
			removeRow( flexibleField, $row, $newRow );
			showNotice( config.successText, 'success' );
			$newRow.find( '.acf-fc-layout-handle' ).first().trigger( 'focus' );
		}

		flexibleField.add( {
			layout: payload.layout,
			before: $row,
			mrnComplete: flexibleField.mrnLazyInstalled ? completeConversion : null
		} );
		if ( ! flexibleField.mrnLazyInstalled ) {
			window.setTimeout( completeConversion, 80 );
		}
	}

	function bootBuilderAdminUiOnce( context ) {
		var bootContext = context || document;

		if ( initialBuilderBootstrapped ) {
			return;
		}

		initialBuilderBootstrapped = true;
		bootBuilderAdminUi( bootContext );
	}

	$( function() {
		bootBuilderAdminUiOnce( document );
	} );

	acf.addAction( 'ready', function( $el ) {
		bootBuilderAdminUiOnce( $el || document );
	} );

	acf.addAction( 'append', function( $el ) {
		bootBuilderAdminUi( $el || document );
	} );

	$( document ).on( 'change select2:select select2:clear', '.layout[data-layout="content_lists"] .acf-field[data-name="list_post_type"] select, .layout[data-layout="content_lists"] .acf-field[data-name="filter_taxonomy"] select', function() {
		var $row = $( this ).closest( '.layout[data-layout="content_lists"]' );

		if ( $row.data( 'mrnSuppressContentListSync' ) ) {
			return;
		}

		scheduleContentListFilterSync( $row );
	} );

	$( document ).on( 'change select2:select select2:clear select2:unselect', '.layout[data-layout="reusable_block"] .acf-field[data-name="block"] select, .layout[data-layout="reusable_block"] .acf-field[data-name="block"] input[type="hidden"]', function() {
		updateReusableBlockEditLink( $( this ).closest( '.layout[data-layout="reusable_block"]' ) );
	} );

	$( document ).on( 'change', '.layout[data-layout="content_lists"] .acf-field[data-name="display_mode"] select', function() {
		refreshContentListLegacyPresentationState( $( this ).closest( '.layout[data-layout="content_lists"]' ) );
	} );

	$( document ).on( 'change', '.layout[data-layout="content_lists"] .acf-field[data-name="link_items"] input[type="checkbox"]', function() {
		syncContentListLinkToggle( $( this ).closest( '.layout[data-layout="content_lists"]' ) );
	} );

	$( document ).on( 'click', '.mrn-convert-reusable-block, .mrn-convert-reusable-block-action', function( event ) {
		event.preventDefault();

		var $button = $( this );
		var $row = $button.closest( '.layout[data-layout="reusable_block"]' );
		var blockId = getSelectedBlockId( $row );

		if ( ! blockId ) {
			showNotice( config.emptySelectionText, 'error' );
			return;
		}

		confirmConversion( $button, function() {
			$button.prop( 'disabled', true ).addClass( 'is-busy' ).text( config.loadingText );

			$.ajax( {
				url: config.ajaxUrl,
				method: 'POST',
				dataType: 'json',
				data: {
					action: config.action,
					nonce: config.nonce,
					block_id: blockId
				}
			} ).done( function( response ) {
				if ( ! response || ! response.success || ! response.data ) {
					showNotice( response && response.data && response.data.message ? response.data.message : config.errorText, 'error' );
					return;
				}

				convertRow( $row, response.data );
			} ).fail( function( xhr ) {
				var message = config.errorText;

				if ( xhr && xhr.responseJSON && xhr.responseJSON.data && xhr.responseJSON.data.message ) {
					message = xhr.responseJSON.data.message;
				}

				showNotice( message, 'error' );
			} ).always( function() {
				$button.prop( 'disabled', false ).removeClass( 'is-busy' ).text( config.confirmButton );
			} );
		} );
	} );
} )( jQuery, window.acf || null, window );
