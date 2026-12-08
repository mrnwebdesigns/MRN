( function() {
	'use strict';

	function getTabbedLayouts() {
		return document.querySelectorAll( '[data-mrn-tabbed-layout]' );
	}

	function getTabButtons( root ) {
		return root ? root.querySelectorAll( '[data-mrn-tab-button]' ) : [];
	}

	function getTabPanels( root ) {
		return root ? root.querySelectorAll( '[data-mrn-tab-panel]' ) : [];
	}

	function getTabPanelContents( root ) {
		return root ? root.querySelectorAll( '[data-mrn-tab-panel-content]' ) : [];
	}

	function getTabSliderElement( root ) {
		return root ? root.querySelector( '[data-mrn-tab-slider]' ) : null;
	}

	function getTransitionEffect( root ) {
		if ( ! root ) {
			return 'instant';
		}

		if ( root.classList.contains( 'mrn-tabbed-layout--transition-slide' ) ) {
			return 'slide';
		}

		if ( root.classList.contains( 'mrn-tabbed-layout--transition-fade' ) ) {
			return 'fade';
		}

		if ( root.classList.contains( 'mrn-tabbed-layout--transition-text-swipe' ) ) {
			return 'text-swipe';
		}

		return 'instant';
	}

	function isSlideEffect( root ) {
		return getTransitionEffect( root ) === 'slide';
	}

	function isVerticalOrientation( root ) {
		return !! root && root.classList.contains( 'mrn-tabbed-layout--orientation-vertical' );
	}

	function getMountedSlider( root ) {
		return root && root.mrnTabSlider ? root.mrnTabSlider : null;
	}

	function shouldEqualizePanelHeights( root ) {
		return !! root && root.getAttribute( 'data-mrn-equal-panel-heights' ) === 'true';
	}

	function shouldManagePanelHeights( root ) {
		return shouldEqualizePanelHeights( root ) || ( isSlideEffect( root ) && isVerticalOrientation( root ) );
	}

	function getCurrentTabIndex( buttons, panels ) {
		var index;

		for ( index = 0; index < buttons.length; index++ ) {
			if ( buttons[ index ].getAttribute( 'aria-selected' ) === 'true' ) {
				return index;
			}
		}

		for ( index = 0; index < panels.length; index++ ) {
			if ( panels[ index ].classList.contains( 'is-active' ) ) {
				return index;
			}
		}

		return 0;
	}

	function getActivePanelIndex( root, buttons, panels ) {
		var slider = getMountedSlider( root );

		if ( slider ) {
			return slider.index;
		}

		return getCurrentTabIndex( buttons || getTabButtons( root ), panels || getTabPanels( root ) );
	}

	function getPanelMeasurementTarget( panel ) {
		var panelContent;

		if ( ! panel ) {
			return null;
		}

		panelContent = panel.querySelector( '[data-mrn-tab-panel-content]' );

		if ( panelContent ) {
			return panelContent.firstElementChild || panelContent;
		}

		return panel;
	}

	function getElementNaturalHeight( element ) {
		if ( ! element ) {
			return 0;
		}

		return Math.ceil( element.scrollHeight || element.offsetHeight || element.getBoundingClientRect().height || 0 );
	}

	function updateTabButtons( buttons, activeIndex ) {
		for ( var index = 0; index < buttons.length; index++ ) {
			var isActive = index === activeIndex;
			var button = buttons[ index ];

			button.setAttribute( 'aria-selected', isActive ? 'true' : 'false' );
			button.setAttribute( 'tabindex', isActive ? '0' : '-1' );
			button.classList.toggle( 'is-active', isActive );
		}
	}

	function syncTabPanels( root, activeIndex ) {
		var panels = getTabPanels( root );
		var panelContents = getTabPanelContents( root );
		var usesSlider = isSlideEffect( root );
		var showsCards = !! ( root.mrnSwipeCards && root.mrnSwipeCards.isCards() );

		panels.forEach( function( panel, index ) {
			var isActive = index === activeIndex;

			panel.classList.toggle( 'is-active', isActive );

			if ( usesSlider || showsCards ) {
				panel.hidden = false;
			} else {
				panel.hidden = ! isActive;
			}
		} );

		panelContents.forEach( function( panelContent, index ) {
			panelContent.setAttribute( 'aria-hidden', index === activeIndex ? 'false' : 'true' );
		} );
	}

	function measurePanelHeight( root ) {
		var panels = getTabPanels( root );
		var activeIndex = getActivePanelIndex( root );
		var maxHeight = 0;

		if ( ! root || ! panels.length || ! shouldManagePanelHeights( root ) ) {
			if ( root ) {
				root.style.removeProperty( '--mrn-tabbed-layout-panel-height' );
			}
			return;
		}

		root.style.removeProperty( '--mrn-tabbed-layout-panel-height' );

		if ( shouldEqualizePanelHeights( root ) ) {
			if ( isSlideEffect( root ) ) {
				panels.forEach( function( panel ) {
					maxHeight = Math.max( maxHeight, getElementNaturalHeight( getPanelMeasurementTarget( panel ) ) );
				} );
			} else {
				panels.forEach( function( panel ) {
					panel.dataset.mrnWasHidden = panel.hidden ? 'true' : 'false';
					panel.hidden = false;
					panel.classList.add( 'is-measuring' );
				} );

				panels.forEach( function( panel ) {
					maxHeight = Math.max( maxHeight, getElementNaturalHeight( getPanelMeasurementTarget( panel ) ) );
				} );

				panels.forEach( function( panel ) {
					panel.classList.remove( 'is-measuring' );
					panel.hidden = panel.dataset.mrnWasHidden === 'true';
					delete panel.dataset.mrnWasHidden;
				} );
			}
		} else if ( panels[ activeIndex ] ) {
			maxHeight = getElementNaturalHeight( getPanelMeasurementTarget( panels[ activeIndex ] ) );
		}

		if ( maxHeight > 0 ) {
			root.style.setProperty( '--mrn-tabbed-layout-panel-height', maxHeight + 'px' );
		} else {
			root.style.removeProperty( '--mrn-tabbed-layout-panel-height' );
		}
	}

	function bindPanelHeightRecalculation( root ) {
		if ( ! shouldManagePanelHeights( root ) || root.getAttribute( 'data-mrn-panel-height-bound' ) === 'true' ) {
			return;
		}

		window.addEventListener( 'resize', function() {
			measurePanelHeight( root );
		} );

		window.addEventListener( 'load', function() {
			measurePanelHeight( root );
		} );

		root.querySelectorAll( 'img' ).forEach( function( image ) {
			if ( image.complete ) {
				return;
			}

			image.addEventListener( 'load', function() {
				measurePanelHeight( root );
			} );

			image.addEventListener( 'error', function() {
				measurePanelHeight( root );
			} );
		} );

		root.setAttribute( 'data-mrn-panel-height-bound', 'true' );
	}

	function getTextSwipeGroups( panel ) {
		var regionSelector = '.mrn-layout-content--text, .mrn-reusable-block__content, .mrn-hero__content';
		var textSelector = '.mrn-ui__head, .mrn-ui__text';
		var groups = [];

		if ( ! panel ) {
			return groups;
		}

		panel.querySelectorAll( regionSelector ).forEach( function( region ) {
			var targets = Array.prototype.filter.call( region.querySelectorAll( textSelector ), function( target ) {
				return target.closest( regionSelector ) === region && ! target.parentElement.closest( textSelector );
			} );

			if ( targets.length ) {
				groups.push( { region: region, targets: targets } );
			}
		} );

		return groups;
	}

	function finishTextSwipe( root ) {
		var transition = root.mrnTabTextSwipe;

		if ( ! transition ) {
			return;
		}

		delete root.mrnTabTextSwipe;
		transition.animations.forEach( function( animation ) {
			animation.cancel();
		} );
		transition.regions.forEach( function( region ) {
			region.classList.remove( 'is-mrn-tab-text-swiping' );
		} );
		syncTabPanels( root, transition.nextIndex );
		measurePanelHeight( root );
	}

	function animateTextSwipePhase( root, transition, groups, direction, entering ) {
		var animations = [];

		groups.forEach( function( group ) {
			var style = window.getComputedStyle( group.region );
			var distance = style.getPropertyValue( '--mrn-tabbed-text-swipe-distance' ).trim() || '4rem';
			var offset = ( entering ? direction : -direction ) < 0 ? 'calc(-1 * ' + distance + ') 0' : distance + ' 0';

			group.region.classList.add( 'is-mrn-tab-text-swiping' );
			transition.regions.push( group.region );
			group.targets.forEach( function( target ) {
				var animation = target.animate(
					entering ? [ { translate: offset, opacity: 0 }, { translate: '0 0', opacity: 1 } ] : [ { translate: '0 0', opacity: 1 }, { translate: offset, opacity: 0 } ],
					{ duration: entering ? 260 : 160, easing: entering ? 'ease-out' : 'ease-in', fill: 'forwards' }
				);
				animations.push( animation );
				transition.animations.push( animation );
			} );
		} );

		return Promise.all( animations.map( function( animation ) {
			return animation.finished.catch( function() {} );
		} ) ).then( function() {
			return root.mrnTabTextSwipe === transition;
		} );
	}

	function activateTextSwipe( root, nextIndex, moveFocus, preferredDirection ) {
		finishTextSwipe( root );

		var buttons = getTabButtons( root );
		var panels = getTabPanels( root );
		var currentIndex = getCurrentTabIndex( buttons, panels );
		var reducedMotion = window.matchMedia && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
		var outgoingGroups = getTextSwipeGroups( panels[ currentIndex ] );

		updateTabButtons( buttons, nextIndex );
		if ( moveFocus && buttons[ nextIndex ] ) {
			buttons[ nextIndex ].focus();
		}

		if ( currentIndex === nextIndex || reducedMotion || ! outgoingGroups.length || typeof outgoingGroups[ 0 ].targets[ 0 ].animate !== 'function' ) {
			syncTabPanels( root, nextIndex );
			measurePanelHeight( root );
			return;
		}

		var direction = preferredDirection || ( nextIndex > currentIndex ? 1 : -1 );
		var transition = { nextIndex: nextIndex, animations: [], regions: [] };
		root.mrnTabTextSwipe = transition;

		animateTextSwipePhase( root, transition, outgoingGroups, direction, false ).then( function( isCurrent ) {
			if ( ! isCurrent ) {
				return false;
			}

			syncTabPanels( root, nextIndex );
			measurePanelHeight( root );
			return animateTextSwipePhase( root, transition, getTextSwipeGroups( panels[ nextIndex ] ), direction, true );
		} ).then( function( isCurrent ) {
			if ( isCurrent ) {
				finishTextSwipe( root );
			}
		} ).catch( function() {
			if ( root.mrnTabTextSwipe === transition ) {
				finishTextSwipe( root );
			}
		} );
	}

	function mountTabSlider( root, initialIndex ) {
		var sliderElement = getTabSliderElement( root );
		var sliderOptions;
		var slider;

		if ( ! isSlideEffect( root ) || ! sliderElement || sliderElement.getAttribute( 'data-mrn-tab-slider-mounted' ) === 'true' || typeof window.Splide === 'undefined' ) {
			return false;
		}

		sliderOptions = {
			type: 'slide',
			perPage: 1,
			perMove: 1,
			arrows: false,
			pagination: false,
			drag: false,
			speed: 600,
			rewind: true,
			waitForTransition: true,
			updateOnMove: true,
			keyboard: false,
			slideFocus: false
		};

		if ( isVerticalOrientation( root ) ) {
			sliderOptions.direction = 'ttb';
			sliderOptions.height = 'var(--mrn-tabbed-layout-panel-height, auto)';
		} else {
			sliderOptions.direction = 'ltr';
			sliderOptions.autoHeight = true;
		}

		slider = new window.Splide( sliderElement, sliderOptions );
		root.mrnTabSlider = slider;

		slider.on( 'mounted moved', function() {
			updateTabButtons( getTabButtons( root ), slider.index );
			syncTabPanels( root, slider.index );
			measurePanelHeight( root );
		} );

		slider.mount();
		sliderElement.setAttribute( 'data-mrn-tab-slider-mounted', 'true' );

		if ( initialIndex > 0 ) {
			slider.go( initialIndex );
		}

		return true;
	}

	function activateTab( root, nextIndex, moveFocus, preferredDirection ) {
		var buttons = getTabButtons( root );
		var panels = getTabPanels( root );
		var slider = getMountedSlider( root );

		if ( ! buttons.length || buttons.length !== panels.length ) {
			return;
		}

		if ( root.mrnResponsiveTabs ) { root.mrnResponsiveTabs.activate( nextIndex, moveFocus ); return; }

		if ( getTransitionEffect( root ) === 'text-swipe' ) {
			activateTextSwipe( root, nextIndex, moveFocus, preferredDirection );
			return;
		}

		updateTabButtons( buttons, nextIndex );

		if ( moveFocus && buttons[ nextIndex ] ) {
			buttons[ nextIndex ].focus();
		}

		if ( slider && isSlideEffect( root ) ) {
			slider.go( nextIndex );
			return;
		}

		syncTabPanels( root, nextIndex );
		measurePanelHeight( root );
	}

	function onTabKeydown( event ) {
		var button = event.currentTarget;
		var root = button ? button.closest( '[data-mrn-tabbed-layout]' ) : null;
		var buttons = getTabButtons( root );
		var currentIndex = Array.prototype.indexOf.call( buttons, button );
		var nextIndex = currentIndex;
		var direction = 0;

		if ( ! buttons.length || currentIndex < 0 ) {
			return;
		}

		switch ( event.key ) {
			case 'ArrowRight':
			case 'ArrowDown':
				nextIndex = ( currentIndex + 1 ) % buttons.length;
				direction = 1;
				break;
			case 'ArrowLeft':
			case 'ArrowUp':
				nextIndex = ( currentIndex - 1 + buttons.length ) % buttons.length;
				direction = -1;
				break;
			case 'Home':
				nextIndex = 0;
				break;
			case 'End':
				nextIndex = buttons.length - 1;
				break;
			default:
				return;
		}

		event.preventDefault();
		activateTab( root, nextIndex, true, direction );
	}

	// One panel copy: native details is the fallback; JS enhances wide screens to tabs.
	function mountResponsiveTabs( root, buttons, initialIndex ) {
		var breakpoint = root.getAttribute( 'data-mrn-tab-accordion' );
		var drawers = root.querySelectorAll( '[data-mrn-tab-drawer]' );
		var panels = getTabPanels( root );
		if ( ! /^(767|991)$/.test( breakpoint || '' ) || drawers.length !== buttons.length || ! window.matchMedia ) {
			return false;
		}
		var query = window.matchMedia( '(max-width: ' + breakpoint + 'px)' );
		var activeIndex = initialIndex;
		function sync( nextIndex, moveFocus ) {
			activeIndex = Math.max( 0, Math.min( buttons.length - 1, nextIndex ) );
			updateTabButtons( buttons, activeIndex );
			root.classList.toggle( 'is-mobile-tabs', query.matches );
			root.classList.toggle( 'is-desktop-tabs', ! query.matches );
			drawers.forEach( function( drawer, index ) {
				var summary = drawer.querySelector( 'summary' );
				drawer.open = ! query.matches || index === activeIndex;
				panels[ index ].hidden = ! query.matches && index !== activeIndex;
				panels[ index ].classList.toggle( 'is-active', index === activeIndex );
				panels[ index ].setAttribute( 'role', query.matches ? 'region' : 'tabpanel' );
				panels[ index ].setAttribute( 'aria-labelledby', query.matches ? summary.id : buttons[ index ].id );
				summary.removeAttribute( 'aria-disabled' );
				if ( query.matches && index === activeIndex ) { summary.setAttribute( 'aria-disabled', 'true' ); }
			} );
			if ( moveFocus ) { ( query.matches ? drawers[ activeIndex ].querySelector( 'summary' ) : buttons[ activeIndex ] ).focus(); }
		}
		root.mrnResponsiveTabs = { activate: sync };
		drawers.forEach( function( drawer, index ) {
			drawer.querySelector( 'summary' ).addEventListener( 'click', function( event ) {
				if ( query.matches ) { event.preventDefault(); sync( index, false ); }
			} );
			drawer.addEventListener( 'toggle', function() {
				if ( query.matches && drawer.open && index !== activeIndex ) { sync( index, false ); }
			} );
		} );
		function onModeChange() {
			var focus = document.activeElement;
			var moveFocus = Array.prototype.some.call( buttons, function( button ) { return button === focus; } ) || Array.prototype.some.call( drawers, function( drawer ) { return drawer.querySelector( 'summary' ) === focus; } );
			sync( activeIndex, moveFocus );
		}
		if ( typeof query.addEventListener === 'function' ) { query.addEventListener( 'change', onModeChange ); } else { query.addListener( onModeChange ); }
		sync( activeIndex, false );
		return true;
	}

	// Swipe Cards: below the breakpoint every panel is a card in one sideways scroll-snap row (CSS),
	// the tab strip is hidden, and dot buttons move between cards. Above it the panels are tabs again,
	// opening on the card that was last in view.
	function mountSwipeCards( root, buttons ) {
		var breakpoint = root.getAttribute( 'data-mrn-tab-cards' );
		var panels = Array.prototype.slice.call( getTabPanels( root ) );
		var track = root.querySelector( '.mrn-tabbed-layout__panels' );
		var tablist = root.querySelector( '[role="tablist"]' );
		if ( ! /^(767|991)$/.test( breakpoint || '' ) || ! track || panels.length < 2 || ! window.matchMedia ) {
			return false;
		}
		var query = window.matchMedia( '(max-width: ' + breakpoint + 'px)' );
		var reducedMotion = window.matchMedia( '(prefers-reduced-motion: reduce)' );
		var dots = document.createElement( 'div' );
		var activeIndex = getActivePanelIndex( root, buttons, panels );
		var pending = false;
		var dotButtons;

		function cardStep() {
			return ( panels[ 1 ].offsetLeft - panels[ 0 ].offsetLeft ) || track.clientWidth || 1;
		}
		function cardInView() {
			return Math.max( 0, Math.min( panels.length - 1, Math.round( Math.abs( track.scrollLeft ) / cardStep() ) ) );
		}
		function markDots() {
			dotButtons.forEach( function( dot, index ) {
				dot.classList.toggle( 'is-active', index === activeIndex );
				if ( index === activeIndex ) { dot.setAttribute( 'aria-current', 'true' ); } else { dot.removeAttribute( 'aria-current' ); }
			} );
		}

		dots.className = 'mrn-tabbed-layout__dots';
		dots.hidden = true;
		dotButtons = panels.map( function( panel, index ) {
			var dot = document.createElement( 'button' );
			dot.type = 'button';
			dot.className = 'mrn-tabbed-layout__dot';
			dot.setAttribute( 'aria-controls', panel.id );
			dot.setAttribute( 'aria-label', 'Show card ' + ( index + 1 ) + ' of ' + panels.length );
			dot.addEventListener( 'click', function() {
				activeIndex = index;
				markDots();
				track.scrollTo( { left: panel.offsetLeft - panels[ 0 ].offsetLeft, behavior: reducedMotion.matches ? 'auto' : 'smooth' } );
			} );
			dots.appendChild( dot );
			return dot;
		} );
		track.parentNode.insertBefore( dots, track.nextSibling );

		function sync() {
			var cards = query.matches;
			root.classList.toggle( 'is-mobile-cards', cards );
			root.classList.toggle( 'is-desktop-tabs', ! cards );
			dots.hidden = ! cards;
			if ( cards ) {
				track.setAttribute( 'role', 'region' );
				track.setAttribute( 'aria-roledescription', 'carousel' );
				track.setAttribute( 'aria-label', tablist ? tablist.getAttribute( 'aria-label' ) : '' );
			} else {
				[ 'role', 'aria-roledescription', 'aria-label' ].forEach( function( name ) { track.removeAttribute( name ); } );
			}
			panels.forEach( function( panel ) {
				panel.setAttribute( 'role', cards ? 'group' : 'tabpanel' );
				if ( cards ) { panel.setAttribute( 'aria-roledescription', 'slide' ); } else { panel.removeAttribute( 'aria-roledescription' ); }
			} );
			if ( cards ) {
				panels.forEach( function( panel ) { panel.hidden = false; } );
				track.scrollLeft = cardStep() * activeIndex;
				markDots();
			} else {
				activateTab( root, activeIndex, false );
			}
		}

		root.mrnSwipeCards = { isCards: function() { return query.matches; } };
		track.addEventListener( 'scroll', function() {
			if ( pending || ! query.matches ) { return; }
			pending = true;
			window.requestAnimationFrame( function() {
				pending = false;
				if ( ! query.matches ) { return; }
				activeIndex = cardInView();
				markDots();
			} );
		}, { passive: true } );
		buttons.forEach( function( button, index ) {
			button.addEventListener( 'click', function() { activeIndex = index; } );
		} );
		if ( typeof query.addEventListener === 'function' ) { query.addEventListener( 'change', sync ); } else { query.addListener( sync ); }
		sync();
		return true;
	}

	function mountTabbedLayout( root ) {
		var buttons;
		var initialIndex = 0;

		if ( ! root || root.getAttribute( 'data-mrn-tabs-mounted' ) === 'true' ) {
			return;
		}

		buttons = getTabButtons( root );

		if ( ! buttons.length || buttons.length !== getTabPanels( root ).length ) {
			return;
		}

		initialIndex = getCurrentTabIndex( buttons, getTabPanels( root ) );

		buttons.forEach( function( button, index ) {
			button.addEventListener( 'click', function() {
				activateTab( root, index, false );
			} );

			button.addEventListener( 'keydown', onTabKeydown );
		} );

		if ( root.hasAttribute( 'data-mrn-tab-accordion' ) ) {
			if ( mountResponsiveTabs( root, buttons, initialIndex ) ) { root.setAttribute( 'data-mrn-tabs-mounted', 'true' ); } else { root.classList.add( 'is-mobile-tabs' ); }
			return; // Keep native disclosures usable if responsive enhancement is unavailable.
		}

		bindPanelHeightRecalculation( root );
		if ( getTransitionEffect( root ) === 'text-swipe' ) {
			window.addEventListener( 'resize', function() {
				finishTextSwipe( root );
			} );
			if ( window.matchMedia ) {
				var motionPreference = window.matchMedia( '(prefers-reduced-motion: reduce)' );
				if ( typeof motionPreference.addEventListener === 'function' ) {
					motionPreference.addEventListener( 'change', function() {
						finishTextSwipe( root );
					} );
				}
			}
		}

		if ( ! isSlideEffect( root ) ) {
			measurePanelHeight( root );
		}

		if ( ! mountTabSlider( root, initialIndex ) ) {
			activateTab( root, initialIndex, false );
		}

		if ( root.hasAttribute( 'data-mrn-tab-cards' ) && ! mountSwipeCards( root, buttons ) ) {
			root.classList.add( 'is-desktop-tabs' );
		}

		root.setAttribute( 'data-mrn-tabs-mounted', 'true' );
	}

	function initTabbedLayouts() {
		var tabbedLayouts = getTabbedLayouts();

		if ( ! tabbedLayouts.length ) {
			return;
		}

		tabbedLayouts.forEach( mountTabbedLayout );
	}

	if ( document.readyState === 'loading' ) {
		document.addEventListener( 'DOMContentLoaded', initTabbedLayouts );
	} else {
		initTabbedLayouts();
	}
} )();
