import { About } from '@/components/about'
import { Coaching } from '@/components/coaching'
import { Contact } from '@/components/contact'
import { Countries } from '@/components/countries'
import { Footer } from '@/components/footer'
import { Header } from '@/components/header'
import { Hero } from '@/components/hero'
import { Services } from '@/components/services'
import { SuccessStories } from '@/components/success-stories'
import { WhyUs } from '@/components/why-us'

export default function HomePage() {
  return (
    <>
      <Header />
      <main id="main">
        <Hero />
        <Services />
        <Coaching />
        <Countries />
        <WhyUs />
        <SuccessStories />
        <About />
        <Contact />
      </main>
      <Footer />
    </>
  )
}
