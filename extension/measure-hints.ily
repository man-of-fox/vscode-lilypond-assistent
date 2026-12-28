% Included only in the temporary build for the editor's measure annotations.
#(define (lilypond-assistent-source-engraver context)
   (let ((events '()))
     (define (record event) (set! events (cons event events)))
     (make-engraver
      (listeners
       ((note-event engraver event) (record event))
       ((rest-event engraver event) (record event))
       ((multi-measure-rest-event engraver event) (record event))
       ((lyric-event engraver event) (record event)))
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
                  (format #t "LA-BAR\t~a\t~a\t~a\t~a~%"
                          (cadr position) bar
                          (if (and (exact-integer? length) (> length 0)) (+ bar length -1) bar)
                          (car position))
                  (when (defined? 'lilypond-assistent-timing-probe)
                    (format #t "LA-TIME\t~a\t~a\t~a\t~a\t~a\t~a~%"
                            (cadr position) (caddr position) bar
                            (ly:moment-main (ly:context-current-moment context))
                            (if (ly:moment? duration) (ly:moment-main duration) 0)
                            (car position)))))))
          events))
       (set! events '())))))

\layout {
  \context { \Voice \consists #lilypond-assistent-source-engraver }
  \context { \Lyrics \consists #lilypond-assistent-source-engraver }
}
