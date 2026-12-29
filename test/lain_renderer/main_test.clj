(ns lain-renderer.main-test
  (:require [clojure.edn :as edn]
            [clojure.java.io :as io]
            [clojure.java.shell :as shell]
            [clojure.test :refer [deftest is run-tests testing]]
            [lain-renderer.main :as renderer])
  (:import [java.io ByteArrayInputStream]
           [java.nio.charset StandardCharsets]
           [java.security MessageDigest]
           [java.util HexFormat]))

(def ^:private example-path "test/fixtures/example.edn")
(def ^:private example (edn/read-string (slurp example-path)))
(def ^:private executable (.getAbsolutePath (io/file "bin/lain-renderer")))

(defn- sha256 [text]
  (let [digest (MessageDigest/getInstance "SHA-256")]
    (.formatHex (HexFormat/of) (.digest digest (.getBytes ^String text StandardCharsets/UTF_8)))))

(deftest layout-reference-drawings
  ;; Captured using the terminal renderer at runtime commit 6a74edf on this fixture.
  (doseq [[layout expected]
          {:stress "e091ab2f71e79334b30f32409a171646f2c97254ea98c1b5e1a6ae85ab688c48"
           :force "56a5bfd787c524ecf84aeaebcd9217d22823e3b6cb9e18de62ce55208b2b9f06"
           :sugiyama "9b2326d9bde0b5784641d52a2daa77ab100de4891c0e888b9a87123e1352bd82"}]
    (testing (name layout)
      (is (= expected (sha256 (renderer/draw (assoc example :options {:layout layout})))))))
  (is (= "(empty graph)\n" (renderer/draw {:nodes [] :edges []}))))

(deftest malformed-requests
  (let [read-text #(renderer/read-request
                    (ByteArrayInputStream. (.getBytes ^String % StandardCharsets/UTF_8)))]
    (is (thrown-with-msg? clojure.lang.ExceptionInfo #"only one" (read-text "{} {}")))
    (is (thrown? Exception (read-text "#=(System/exit 2)"))))
  (is (thrown-with-msg? clojure.lang.ExceptionInfo #"Expected an EDN graph map"
                        (renderer/draw (list :nodes [] :edges []))))
  (is (thrown-with-msg? clojure.lang.ExceptionInfo #"Input exceeds 1 MiB"
                        (renderer/read-request (ByteArrayInputStream. (byte-array 1048577)))))
  (is (thrown-with-msg? clojure.lang.ExceptionInfo #"Node IDs must be unique"
                        (renderer/draw (update example :nodes conj (first (:nodes example))))))
  (is (thrown-with-msg? clojure.lang.ExceptionInfo #"Edges must be pairs"
                        (renderer/draw (update example :edges conj ["a" "missing"]))))
  (is (thrown-with-msg? clojure.lang.ExceptionInfo #"Layout must be"
                        (renderer/draw (assoc example :options {:layout :unknown})))))

(deftest standalone-command
  (testing "an explicit relative file path is resolved from the caller's directory"
    (let [{:keys [exit out err]} (shell/sh executable "example.edn" :dir "test/fixtures")]
      (is (= {:exit 0 :out (renderer/draw example) :err ""}
             {:exit exit :out out :err err}))))
  (testing "a graph can be piped straight into the command"
    (let [request (assoc example :options {:layout :sugiyama})
          {:keys [exit out err]} (shell/sh executable :in (pr-str request) :dir "/tmp")]
      (is (= {:exit 0 :out (renderer/draw request) :err ""}
             {:exit exit :out out :err err}))))
  (testing "errors go to stderr with a nonzero exit"
    (let [{:keys [exit out err]} (shell/sh executable "-" :in "{:nodes [] :edges [[\"a\" \"b\"]]}")]
      (is (= 1 exit))
      (is (= "" out))
      (is (re-find #"lain-renderer: Edges must be pairs" err)))))

(defn -main [& _]
  (let [{:keys [fail error]} (run-tests 'lain-renderer.main-test)]
    (shutdown-agents)
    (when (pos? (+ fail error))
      (System/exit 1))))
