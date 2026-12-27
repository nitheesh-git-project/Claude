// The guided check's patient lines in plain everyday Hindi. The server still
// chooses the words (assessmentRun.ts buildLiveDisplay, English, whitelisted);
// a screen that is set to Hindi looks the line up here and shows it large, with
// the English kept underneath. So the physiotherapist and the patient always
// have one shared line, and a line with no Hindi yet is simply shown in English.
//
// The Hindi is a first draft: a native speaker on the clinic's side should read
// it before it is relied on (docs/rules/clinical.md, "Hindi on the patient's
// screen"). Offered only while Settings -> Booking rules has Hindi on, the one
// switch for every Hindi draft. The home exercises have their own file
// (exerciseHindi.ts). The scored questionnaires are not here: a
// questionnaire counts only in a translation that has been tested.

const score = (part: string) => `अभी आपके ${part} में कितना दर्द है? 0 से 10 तक एक नंबर बताइए।`;

export const SESSION_HINDI: Readonly<Record<string, string>> = {
  // --- Said on every check -------------------------------------------------------
  "Get ready. We will start together.": "तैयार हो जाइए। हम साथ में शुरू करेंगे।",
  "Thank you for your answers. Has anything changed since?": "आपके जवाबों के लिए धन्यवाद। तब से कुछ बदला है?",
  "Well done. You can rest now.": "बहुत अच्छा। अब आराम कीजिए।",
  "Take a slow breath. We will talk about it together.": "धीरे से साँस लीजिए। हम इसके बारे में बात करेंगे।",
  "Have a rest.": "थोड़ा आराम कीजिए।",
  "We will carry on when you are ready.": "जब आप तैयार हों, तब आगे बढ़ेंगे।",
  "Please wait a moment.": "कृपया थोड़ा रुकिए।",
  "Your physiotherapist will be with you shortly.": "आपके फिज़ियोथेरेपिस्ट अभी आते हैं।",
  "Watch how it is done.": "ध्यान से देखिए, इसे कैसे करते हैं।",
  "Then you will try it while we watch.": "फिर आप करेंगे और हम देखेंगे।",
  "Your turn. Show us how you do it.": "अब आपकी बारी। करके दिखाइए।",
  "Go at your own pace.": "अपनी रफ़्तार से कीजिए।",
  "That is everything for today. Thank you.": "आज के लिए बस इतना ही। धन्यवाद।",
  "Starting in": "शुरू होगा",
  "Time left": "बचा समय",
  Time: "समय",
  Finished: "समय पूरा",
  "Your physiotherapist will start soon": "आपके फिज़ियोथेरेपिस्ट जल्द शुरू करेंगे",
  "Keep your video call open.": "अपनी वीडियो कॉल चालू रखिए।",
  "Pause the picture": "तस्वीर रोकिए",
  "Play the picture": "तस्वीर चलाइए",
  // Over the live picture while an angle is read on the call.
  "Got it. You can relax.": "हो गया। अब आराम कीजिए।",
  "Move so your whole leg is in the picture.": "ऐसे आइए कि पूरा पैर दिखे।",

  // --- The checks' own steps -------------------------------------------------------
  "A few safety questions first.": "पहले सुरक्षा के कुछ सवाल।",
  "A few questions for you first.": "पहले आपसे कुछ सवाल।",
  "How is your knee right now? Say a number from 0 to 10.": score("घुटने"),
  "How is your neck right now? Say a number from 0 to 10.": score("गर्दन"),
  "How is your back right now? Say a number from 0 to 10.": score("कमर"),
  "How is your arm right now? Say a number from 0 to 10.": score("हाथ"),
  "How is your hip right now? Say a number from 0 to 10.": score("कूल्हे"),
  "How is your ankle right now? Say a number from 0 to 10.": score("टखने"),
  "How is the pain right now? Say a number from 0 to 10.": "अभी कितना दर्द है? 0 से 10 तक एक नंबर बताइए।",
  "Tell us how hard each task is: 0 is unable, 4 is no difficulty.": "बताइए हर काम कितना मुश्किल है: 0 यानी नहीं कर सकते, 4 यानी कोई मुश्किल नहीं।",
  "Slide your heel towards your bottom. Hold it there.": "एड़ी को धीरे-धीरे कूल्हे की तरफ़ सरकाइए। वहीं रोकिए।",
  "Let your knee drop straight, then tighten the thigh.": "घुटना सीधा छोड़िए, फिर जाँघ कसिए।",
  "Arms crossed. Stand up and sit down as many times as you can.": "हाथ सीने पर रखिए। जितनी बार हो सके, उठिए और बैठिए।",
  "Walk at your normal pace until we say stop.": "अपनी आम चाल से चलिए, जब तक हम रुकने को न कहें।",
  "We will go over today together.": "आज की जाँच पर साथ में बात करेंगे।",
  "We will learn some exercises for home together.": "अब घर के लिए कुछ कसरत साथ में सीखेंगे।",
  "Turn your head slowly to each side. Stop if it hurts.": "सिर को धीरे-धीरे दोनों तरफ़ घुमाइए। दर्द हो तो रुक जाइए।",
  "Lift your arm as far as is comfortable. Hold it there.": "हाथ को उतना ऊपर उठाइए जितना आराम से हो। वहीं रोकिए।",
  "Bring your knee towards your chest. Hold it there.": "घुटने को छाती की तरफ़ लाइए। वहीं रोकिए।",
  "Pull your foot up towards you, then point it away.": "पंजे को अपनी तरफ़ खींचिए, फिर आगे की तरफ़ तानिए।",
  "Move as far as is comfortable. Hold it there.": "जितना आराम से हो, उतना हिलाइए। वहीं रोकिए।",
  "Walk at your normal pace. Your helper stays beside you.": "अपनी आम चाल से चलिए। आपके साथी पास में रहेंगे।",
  "Tell us how much help you need to walk.": "बताइए, चलने में आपको कितनी मदद चाहिए।",
  "Stand up, walk to the mark, turn, come back and sit.": "उठिए, निशान तक चलिए, मुड़िए, वापस आकर बैठिए।",
  "Arms crossed. Stand up and sit down five times.": "हाथ सीने पर रखिए। पाँच बार उठिए और बैठिए।",
  "Show us how your child sits, crawls and stands.": "दिखाइए, बच्चा कैसे बैठता, घुटनों पर चलता और खड़ा होता है।",
  "Let go when your child is steady. Stay close.": "जब बच्चा सँभल जाए तब हाथ छोड़िए। पास ही रहिए।",
  "Call your child towards you.": "बच्चे को अपनी तरफ़ बुलाइए।",
  "Hold this position. Your helper stays beside you.": "इसी तरह खड़े रहिए। आपके साथी पास में रहेंगे।",
  "Tell us which everyday tasks you need help with.": "बताइए, रोज़ के किन कामों में आपको मदद चाहिए।",
  "Sit quietly. Hold your monitor up to the camera.": "चुपचाप बैठिए। अपनी मशीन कैमरे को दिखाइए।",
  "How breathless are you now? Say a number from 0 to 10.": "अभी साँस कितनी फूल रही है? 0 से 10 तक एक नंबर बताइए।",
  "Arms crossed. Stand up and sit down at your own pace.": "हाथ सीने पर रखिए। अपनी रफ़्तार से उठिए और बैठिए।",
  "Sit and rest. Hold your monitor up to the camera.": "बैठकर आराम कीजिए। अपनी मशीन कैमरे को दिखाइए।",

  // --- The library's tests -----------------------------------------------------------
  "Bend forward slowly. Stop where it starts to hurt.": "धीरे-धीरे आगे झुकिए। जहाँ दर्द शुरू हो, वहीं रुकिए।",
  "Bend backwards, then to each side. Stop if it hurts.": "पीछे झुकिए, फिर दोनों तरफ़। दर्द हो तो रुक जाइए।",
  "Ten bends each way. Tell us if it gets better or worse.": "हर तरफ़ दस बार झुकिए। बताइए, दर्द घटता है या बढ़ता है।",
  "Lift your straight leg slowly. Say when you feel it.": "सीधा पैर धीरे-धीरे उठाइए। जब खिंचाव या दर्द लगे, बताइए।",
  "Slump, chin down, then straighten one knee.": "कमर झुकाकर बैठिए, ठुड्डी नीचे, फिर एक घुटना सीधा कीजिए।",
  "A few steps on your heels, then on your toes.": "कुछ कदम एड़ियों पर, फिर पंजों पर चलिए।",
  "Lift your bottom and hold it there.": "कूल्हे ऊपर उठाइए और वहीं रोकिए।",
  "Reach one arm and the other leg out. Hold it steady.": "एक हाथ आगे और दूसरी तरफ़ का पैर पीछे फैलाइए। स्थिर रहिए।",
  "Lift one foot and hold. Then the other side.": "एक पैर उठाकर रुकिए। फिर दूसरी तरफ़।",
  "Stand on one leg for a moment. Then the other.": "थोड़ी देर एक पैर पर खड़े रहिए। फिर दूसरे पर।",
  "Nod down, look up, then ear to each shoulder.": "सिर नीचे कीजिए, ऊपर देखिए, फिर कान को दोनों कंधों की तरफ़ लाइए।",
  "Tuck your chin, lift your head a little, and hold.": "ठुड्डी अंदर कीजिए, सिर थोड़ा उठाइए और रोकिए।",
  "Arm out, wrist back, head away. Tell us what you feel.": "हाथ बाहर फैलाइए, कलाई पीछे मोड़िए, सिर दूसरी तरफ़। बताइए क्या महसूस होता है।",
  "Shrug up, then lift each arm against a gentle push.": "कंधे ऊपर उठाइए, फिर हल्के दबाव के सामने एक-एक हाथ उठाइए।",
  "Arms crossed. Turn to each side, hips still.": "हाथ सीने पर रखिए। कूल्हे न हिलाइए, दोनों तरफ़ मुड़िए।",
  "Back to the wall. Lift your arms and reach back to the wall.": "पीठ दीवार से लगाइए। हाथ उठाकर पीछे दीवार तक ले जाइए।",
  "One slow deep breath. Say a number from 0 to 10.": "एक धीमी गहरी साँस लीजिए। 0 से 10 तक एक नंबर बताइए।",
  "Arch back over the chair ten times. Better or worse?": "कुर्सी पर दस बार पीछे की तरफ़ झुकिए। दर्द घटा या बढ़ा?",
  "Hand behind your head, then up your back.": "हाथ सिर के पीछे ले जाइए, फिर पीठ के पीछे ऊपर की तरफ़।",
  "Lift your arm out to the side, up and down. Where does it hurt?": "हाथ बगल से ऊपर उठाइए और नीचे लाइए। दर्द कहाँ होता है?",
  "Slide your hand up the wall as high as is comfortable.": "हाथ को दीवार पर उतना ऊपर सरकाइए जितना आराम से हो।",
  "Arm out in front, thumb up. Hold it there.": "हाथ सामने, अँगूठा ऊपर। वहीं रोकिए।",
  "Back to the camera. Lift both arms up and down, five times.": "पीठ कैमरे की तरफ़। दोनों हाथ पाँच बार ऊपर-नीचे कीजिए।",
  "Back of your hand on your lower back. Lift it away.": "हाथ का पिछला हिस्सा कमर पर रखिए। अब हाथ को कमर से दूर उठाइए।",
  "Bend your elbow all the way, then straighten it.": "कोहनी पूरी मोड़िए, फिर सीधी कीजिए।",
  "Forearm on the table. Bend your wrist down, then up.": "बाँह मेज़ पर रखिए। कलाई नीचे मोड़िए, फिर ऊपर।",
  "Elbow at your side. Turn your palm up, then down.": "कोहनी बगल में रखिए। हथेली ऊपर कीजिए, फिर नीचे।",
  "Make a fist, open, then thumb to each fingertip.": "मुट्ठी बनाइए, खोलिए, फिर अँगूठा हर उँगली के सिरे से लगाइए।",
  "Squeeze the towel. Say a number from 0 to 10.": "तौलिया कसकर दबाइए। 0 से 10 तक दर्द का नंबर बताइए।",
  "Backs of the hands together for a minute. Any tingling?": "दोनों हाथों का पिछला हिस्सा एक मिनट मिलाकर रखिए। झनझनाहट होती है?",
  "Lift the back of your hand against a push. Say a number.": "दबाव के सामने हाथ का पिछला हिस्सा ऊपर उठाइए। दर्द का नंबर बताइए।",
  "Hold the rail. Step up with one leg, then the other.": "रेलिंग पकड़िए। एक पैर से ऊपर चढ़िए, फिर दूसरे से।",
  "Ankle on the other knee, let it drop. Say a number.": "एक टखना दूसरे घुटने पर रखिए, घुटना ढीला छोड़िए। दर्द का नंबर बताइए।",
  "Hold the rail. Lower one heel slowly to the floor.": "रेलिंग पकड़िए। एक एड़ी धीरे-धीरे ज़मीन तक लाइए।",
  "Hold on, bend your knees a little and stand. Say a number.": "सहारा पकड़िए, घुटने थोड़े मोड़िए और खड़े होइए। दर्द का नंबर बताइए।",
  "Tighten your thigh and lift your straight leg.": "जाँघ कसिए और सीधा पैर उठाइए।",
  "Up the stairs and back down, using the rail.": "रेलिंग पकड़कर सीढ़ियाँ चढ़िए और उतरिए।",
  "Knee to the wall, heel down. Move the foot back bit by bit.": "घुटना दीवार से लगाइए, एड़ी ज़मीन पर। पैर थोड़ा-थोड़ा पीछे लीजिए।",
  "On one leg, rise up on your toes. As many as you can.": "एक पैर पर खड़े होकर पंजे पर उठिए। जितनी बार हो सके।",
  "Your first steps this morning: say a number from 0 to 10.": "आज सुबह के पहले कदम: दर्द का नंबर बताइए, 0 से 10 तक।",
  "Hold on and hop gently ten times.": "सहारा पकड़िए और दस बार हल्के से उछलिए।",
  "Arms crossed. Stand and sit five times, quickly and safely.": "हाथ सीने पर रखिए। पाँच बार जल्दी पर सँभलकर उठिए और बैठिए।",
  "Move the ten small things into the bowl, one at a time.": "दस छोटी चीज़ें एक-एक करके कटोरे में डालिए।",
  "Sit tall. Reach forward as far as you can, then to each side.": "सीधे बैठिए। जितना हो सके आगे हाथ बढ़ाइए, फिर दोनों तरफ़।",
  "Hold each position for ten seconds.": "हर तरीके से दस सेकंड खड़े रहिए।",
  "Arms out, palms up. Eyes shut for ten seconds.": "हाथ सामने, हथेलियाँ ऊपर। दस सेकंड आँखें बंद रखिए।",
  "Finger to nose and back. Then heel down the other shin.": "उँगली नाक तक ले जाइए और वापस। फिर एड़ी दूसरे पैर की पिंडली पर नीचे सरकाइए।",
  "Tap the step as many times as you can.": "पैर से सीढ़ी को जितनी बार हो सके छूइए।",
  "Move from the bed to the chair, as you usually do.": "बिस्तर से कुर्सी पर जाइए, जैसे रोज़ जाते हैं।",
  "Push down and lift your bottom off the seat. Hold.": "हाथों से नीचे दबाकर सीट से ऊपर उठिए। रुकिए।",
  "Push your wheelchair to the mark.": "व्हीलचेयर को निशान तक चलाइए।",
  "Push forward against the hand, then pull back.": "हाथ के सामने आगे धक्का दीजिए, फिर पीछे खींचिए।",
  "One deep breath, then a strong cough.": "एक गहरी साँस लीजिए, फिर ज़ोर से खाँसिए।",
  "Any red marks on the skin this week?": "इस हफ़्ते त्वचा पर कोई लाल निशान दिखा?",
  "How tired are you right now? Say a number from 0 to 10.": "अभी कितनी थकान है? 0 से 10 तक एक नंबर बताइए।",
  "Walk quickly and safely past the mark.": "जल्दी पर सँभलकर निशान के आगे तक चलिए।",
  "Walk up and down for two minutes, at your own pace.": "अपनी रफ़्तार से दो मिनट इधर से उधर चलिए।",
  "Thumb to each fingertip, as fast as you can.": "अँगूठा हर उँगली के सिरे से लगाइए, जितनी जल्दी हो सके।",
  "Feet together. Ten seconds eyes open, then shut.": "दोनों पैर मिलाइए। दस सेकंड आँखें खुली, फिर दस सेकंड बंद।",
  "Eyes shut. Say yes when you feel a touch.": "आँखें बंद कीजिए। छूना महसूस हो तो \u201cहाँ\u201d बोलिए।",
  "Turn all the way round, then back the other way.": "पूरा गोल घूमिए, फिर दूसरी तरफ़ से।",
  "Stand, walk and sit again, counting back out loud.": "उठिए, चलिए और वापस बैठिए, साथ में ज़ोर से उलटी गिनती बोलिए।",
  "Tap finger and thumb, big and fast.": "उँगली और अँगूठे को बार-बार मिलाइए, बड़ा खोलकर और जल्दी।",
  "Step over each line on the floor.": "ज़मीन की हर लकीर के ऊपर से कदम रखिए।",
  "Arm out. Reach forward as far as you can, feet still.": "हाथ सामने। पैर न हिलाइए, जितना हो सके आगे बढ़िए।",
  "Use the chair to get down to the floor and back up.": "कुर्सी के सहारे ज़मीन पर बैठिए और वापस उठिए।",
  "March on the spot for two minutes. Slow down if you need to.": "एक ही जगह दो मिनट कदमताल कीजिए। ज़रूरत हो तो धीमे हो जाइए।",
  "March on the spot and talk to us.": "एक ही जगह कदमताल कीजिए और हमसे बात करते रहिए।",
  "Show us both ankles close to the camera.": "दोनों टखने कैमरे के पास दिखाइए।",
  "Does your breastbone click or hurt when you move?": "हिलने पर छाती की हड्डी में आवाज़ या दर्द होता है?",
  "Sit back and breathe normally.": "आराम से टेक लगाकर बैठिए और सामान्य साँस लीजिए।",
  "Do you cough up phlegm most days?": "क्या ज़्यादातर दिन खाँसी में बलगम आता है?",
  "Follow the toy to each side.": "खिलौने को दोनों तरफ़ देखिए।",
  "Roll over to reach the toy.": "पलटकर खिलौने तक पहुँचिए।",
  "Pick up the toy and stand up again.": "खिलौना उठाइए और फिर खड़े होइए।",
  "Up three stairs and back down.": "तीन सीढ़ियाँ चढ़िए और वापस उतरिए।",
  "Hop on one leg as many times as you can.": "एक पैर पर जितनी बार हो सके उछलिए।",
  "Walk across the room, then on your heels.": "कमरे में चलिए, फिर एड़ियों पर चलिए।",
  "Catch the ball and throw it back.": "गेंद पकड़िए और वापस फेंकिए।",
};

/** A line in Hindi, or null when there is none (it is then shown in English). */
export function inHindi(line: string): string | null {
  return SESSION_HINDI[line] ?? null;
}

const STEP = /^Step (\d+) of (\d+)$/;
const EXERCISE = /^Exercise (\d+) of (\d+)$/;

/** "Step 4 of 8" and "Exercise 2 of 4" in Hindi. */
export function counterInHindi(text: string): string {
  const step = STEP.exec(text);
  if (step) return `कदम ${step[1]} / ${step[2]}`;
  const exercise = EXERCISE.exec(text);
  return exercise ? `कसरत ${exercise[1]} / ${exercise[2]}` : text;
}

export type SessionLanguage = "en" | "hi";

/** The line a screen shows large, and the English to keep under it when the
 *  large one is Hindi. `more`: lines kept elsewhere (the home exercises'). */
export function spoken(line: string, language: SessionLanguage, more?: Readonly<Record<string, string>>): { text: string; lang: SessionLanguage; english: string | null } {
  const hindi = language === "hi" ? (inHindi(line) ?? more?.[line]) : null;
  return hindi ? { text: hindi, lang: "hi", english: line } : { text: line, lang: "en", english: null };
}

