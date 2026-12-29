#(define la-probe-scores (make-hash-table))
#(define (la-probe-score-id context)
   (let ((score (ly:context-find context 'Score)))
     (or (hashq-ref la-probe-scores score)
         (let ((id (1+ (hash-count (const #t) la-probe-scores))))
           (hashq-set! la-probe-scores score id)
           id))))

% Included only in the temporary build for the editor's measure annotations.
#(define (lilypond-assistent-source-engraver context)
   (let ((events '()))
     (define (record event) (set! events (cons event events)))
     (define (timing?) (defined? 'lilypond-assistent-timing-probe))
     (make-engraver
      (listeners
       ((note-event engraver event) (record event))
       ((rest-event engraver event) (record event))
       ((multi-measure-rest-event engraver event) (record event))
       ((lyric-event engraver event) (record event))
       ((skip-event engraver event) (when (timing?) (record event)))
       ((key-change-event engraver event) (when (timing?) (record event)))
       ((tempo-change-event engraver event) (when (timing?) (record event))))
      ((process-music engraver)
       (let ((bar (ly:context-property context 'currentBarNumber 1)))
         (for-each
          (lambda (event)
            (let ((origin (ly:event-property event 'origin #f)))
              (when (ly:input-location? origin)
                (let* ((position (ly:input-file-line-char-column origin))
                       (is-multi-rest? (ly:in-event-class? event 'multi-measure-rest-event))
                       (duration (ly:event-property event 'length #f))
                       (measure-length (ly:context-property context 'measureLength #f))
                       (measure (if (ly:moment? measure-length)
                                    (ly:moment-main measure-length) measure-length))
                       (length (if (and is-multi-rest? (ly:moment? duration)
                                        (number? measure) (> measure 0))
                                   (/ (ly:moment-main duration)
                                      measure)
                                   1)))
                  (unless (or (ly:in-event-class? event 'key-change-event)
                              (ly:in-event-class? event 'tempo-change-event)
                              (ly:in-event-class? event 'skip-event))
                    (format #t "LA-BAR\t~a\t~a\t~a\t~a~%"
                          (cadr position) bar
                          (if (and (exact-integer? length) (> length 0)) (+ bar length -1) bar)
                          (car position)))
                  (when (timing?)
                    (format #t "LA-TIME\t~a\t~a\t~a\t~a\t~a\t~a\t~a~%"
                            (cadr position) (caddr position) bar
                            (ly:moment-main (ly:context-current-moment context))
                            (if (ly:moment? duration) (ly:moment-main duration) 0)
                            (la-probe-score-id context) (car position)))))))
          events))
       (set! events '())))))

\layout {
  \context { \Voice \consists #lilypond-assistent-source-engraver }
  \context { \Lyrics \consists #lilypond-assistent-source-engraver }
}
